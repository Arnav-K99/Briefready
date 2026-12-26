import asyncio
import json
import logging
from dataclasses import dataclass, field
from math import isfinite
from os import environ
from time import monotonic
from typing import Protocol, runtime_checkable
from urllib.parse import urlsplit

from openai import APIConnectionError, APIStatusError, APITimeoutError, AsyncOpenAI, OpenAIError
import httpx

from .timing import NVIDIA_REQUEST_TIMEOUT


logger = logging.getLogger(__name__)


class ModelUnavailable(Exception):
    def __init__(self, message="AI inference is unavailable.", *, reason="unavailable", retry_after=None):
        super().__init__(message)
        self.reason = reason
        self.retry_after = retry_after


class Model(Protocol):
    async def complete(self, system: str, payload: str) -> str: ...


@runtime_checkable
class StructuredModel(Protocol):
    async def complete_structured(self, system: str, payload: str, schema: dict) -> str: ...


@dataclass(frozen=True)
class NVIDIAConfig:
    api_key: str = field(repr=False)
    base_url: str = "https://integrate.api.nvidia.com/v1"
    model: str = "nvidia/nemotron-3-ultra-550b-a55b"

    @classmethod
    def from_env(cls):
        key = environ.get("NVIDIA_API_KEY", "").strip()
        if not key:
            return None
        return cls(
            api_key=key,
            base_url=environ.get("NVIDIA_BASE_URL", cls.base_url),
            model=environ.get("NVIDIA_MODEL", cls.model),
        )

    def __post_init__(self):
        url = urlsplit(self.base_url)
        if (url.scheme != "https" or not url.hostname or url.username
                or url.password or url.query or url.fragment or not self.model.strip()):
            raise ValueError("Configure an HTTPS NVIDIA API base URL and a model name.")


@dataclass(frozen=True)
class GroqConfig:
    api_key: str = field(repr=False)
    base_url = "https://api.groq.com/openai/v1"
    model: str = "openai/gpt-oss-120b"

    @classmethod
    def from_env(cls):
        key = environ.get("GROQ_API_KEY", "").strip()
        if not key:
            raise RuntimeError("Set GROQ_API_KEY when AI_PROVIDER=groq.")
        return cls(key, environ.get("GROQ_MODEL", cls.model).strip() or cls.model)


@dataclass(frozen=True)
class GeminiConfig:
    api_key: str = field(repr=False)
    base_url = "https://generativelanguage.googleapis.com/v1beta/openai/"
    model: str = "gemini-3.1-flash-lite"

    @classmethod
    def from_env(cls):
        key = environ.get("GEMINI_API_KEY", "").strip()
        if not key:
            return None
        return cls(key, environ.get("GEMINI_MODEL", cls.model).strip() or cls.model)


class ChatCompletions:
    transient_attempts = 2
    transient_delay = 0.35
    rate_limit_attempts = 2
    default_rate_limit_delay = 30.0
    max_rate_limit_delay = 60.0

    def __init__(self, config: NVIDIAConfig | GroqConfig | GeminiConfig, client: AsyncOpenAI | None = None):
        self.model = config.model
        self.client = client or AsyncOpenAI(
            api_key=config.api_key, base_url=config.base_url,
            timeout=httpx.Timeout(NVIDIA_REQUEST_TIMEOUT, connect=8.0), max_retries=0,
        )

    async def close(self):
        await self.client.close()

    async def _complete(self, system: str, payload: str, **options) -> str:
        for attempt in range(max(self.rate_limit_attempts, self.transient_attempts)):
            attempts = self.transient_attempts
            delay = self.transient_delay * (attempt + 1)
            retry_hint = None
            try:
                completion = await self.client.chat.completions.create(
                    model=self.model,
                    messages=[{"role": "system", "content": system}, {"role": "user", "content": payload}],
                    temperature=0.2,
                    stream=False,
                    **options,
                )
                if not completion.choices or completion.choices[0].finish_reason != "stop":
                    return ""
                return completion.choices[0].message.content or ""
            except APIStatusError as error:
                retry = error.status_code >= 500
                reason = "unavailable"
                if error.status_code == 400 and options.get("response_format", {}).get("type") == "json_schema":
                    if error.code in ("json_validate_failed", "failed_generation"):
                        reason = "structured_output"
                if error.status_code in (401, 403, 404):
                    reason = "configuration"
                if error.status_code == 429:
                    reason = "rate_limited"
                    retry_after = error.response.headers.get("retry-after", "").strip()
                    attempts = self.rate_limit_attempts
                    try:
                        delay = float(retry_after)
                    except ValueError:
                        delay = self.default_rate_limit_delay
                    retry = isfinite(delay) and 0 <= delay <= self.max_rate_limit_delay
                    if retry_after and isfinite(delay) and 0 < delay <= 7 * 86400:
                        retry_hint = delay
                    delay = max(delay, 1.0)
            except APITimeoutError:
                reason = "timeout"
                retry = True
            except APIConnectionError:
                reason = "connection"
                retry = True
            except OpenAIError:
                reason = "unavailable"
                retry = False
            if not retry or attempt + 1 >= attempts:
                logger.warning("AI provider call stopped (%s).", reason)
                raise ModelUnavailable(reason=reason, retry_after=retry_hint) from None
            await asyncio.sleep(delay)
        raise ModelUnavailable()

class NVIDIA(ChatCompletions):
    async def complete(self, system: str, payload: str) -> str:
        return await self._complete(system, payload, max_tokens=8192,
                                    extra_body={"chat_template_kwargs": {"enable_thinking": False}})


def _strict_schema(schema: dict) -> dict:
    """Prepare Pydantic's JSON Schema for Groq's strict decoder."""
    result = {key: value for key, value in schema.items() if key not in ("default", "title")}
    for field in ("$defs", "properties"):
        if field in result:
            result[field] = {name: _strict_schema(value) for name, value in result[field].items()}
    if "properties" in result:
        result["required"] = list(result["properties"])
        result["additionalProperties"] = False
    if "items" in result:
        result["items"] = _strict_schema(result["items"])
    if "anyOf" in result:
        result["anyOf"] = [_strict_schema(value) for value in result["anyOf"]]
    return result


class Groq(ChatCompletions):
    transient_attempts = 3
    transient_delay = 1.5
    rate_limit_attempts = 3
    default_rate_limit_delay = 60.0
    max_rate_limit_delay = 65.0

    async def complete(self, system: str, payload: str) -> str:
        return await self._complete(system, payload, max_completion_tokens=4096, reasoning_effort="low")

    async def complete_structured(self, system: str, payload: str, schema: dict) -> str:
        try:
            return await self._complete(
                system, payload, max_completion_tokens=4096, reasoning_effort="low",
                response_format={
                    "type": "json_schema",
                    "json_schema": {"name": schema["title"], "strict": True, "schema": _strict_schema(schema)},
                },
            )
        except ModelUnavailable as error:
            if error.reason != "structured_output":
                raise
        # The graph still validates the fallback against the same schema and source evidence.
        return await self._complete(
            system + "\n" + json.dumps(schema, separators=(",", ":")), payload,
            max_completion_tokens=4096, reasoning_effort="low", response_format={"type": "json_object"},
        )



class Gemini(ChatCompletions):
    async def complete(self, system: str, payload: str) -> str:
        return await self._complete(system, payload, max_completion_tokens=4096)

    async def complete_structured(self, system: str, payload: str, schema: dict) -> str:
        return await self._complete(
            system, payload, max_completion_tokens=4096,
            response_format={
                "type": "json_schema",
                "json_schema": {"name": schema["title"], "schema": schema},
            },
        )


class GroqFallback:
    def __init__(self, primary: Groq, fallback: Gemini | NVIDIA):
        self.primary = primary
        self.fallback = fallback
        self.primary_resume_at = 0.0

    async def close(self):
        try:
            await self.primary.close()
        finally:
            await self.fallback.close()

    async def _with_fallback(self, primary, fallback, *args):
        if monotonic() >= self.primary_resume_at:
            try:
                return await primary(*args)
            except ModelUnavailable as error:
                if error.reason not in ("rate_limited", "timeout", "connection"):
                    raise
                if error.reason == "rate_limited" and error.retry_after:
                    self.primary_resume_at = monotonic() + error.retry_after
                logger.info("Using %s fallback after Groq %s.", type(self.fallback).__name__, error.reason)
        return await fallback(*args)

    async def complete(self, system: str, payload: str) -> str:
        return await self._with_fallback(self.primary.complete, self.fallback.complete, system, payload)

    async def complete_structured(self, system: str, payload: str, schema: dict) -> str:
        async def fallback(prompt, data, contract):
            if isinstance(self.fallback, StructuredModel):
                return await self.fallback.complete_structured(prompt, data, contract)
            return await self.fallback.complete(
                prompt + "\n" + json.dumps(contract, separators=(",", ":")), data,
            )

        return await self._with_fallback(self.primary.complete_structured, fallback, system, payload, schema)


def configured_provider():
    name = environ.get("AI_PROVIDER", "nvidia").strip().lower()
    if name == "groq-zdr":
        if environ.get("GROQ_ZDR_CONFIRMED", "").strip().lower() != "true":
            raise RuntimeError("Enable ZDR in Groq Data Controls for this key’s organization, then set GROQ_ZDR_CONFIRMED=true.")
        return Groq(GroqConfig.from_env())
    if name == "groq":
        primary = GroqConfig.from_env()
        selection = environ.get("GROQ_FALLBACK", "gemini").strip().lower()
        if selection == "nvidia":
            fallback = NVIDIAConfig.from_env()
            if not fallback:
                raise RuntimeError("Set NVIDIA_API_KEY when GROQ_FALLBACK=nvidia.")
            return GroqFallback(Groq(primary), NVIDIA(fallback))
        if selection == "gemini":
            fallback = GeminiConfig.from_env()
            return GroqFallback(Groq(primary), Gemini(fallback)) if fallback else Groq(primary)
        if selection == "none":
            return Groq(primary)
        raise RuntimeError("GROQ_FALLBACK must be gemini, nvidia, or none.")
    if name == "nvidia":
        config = NVIDIAConfig.from_env()
        return NVIDIA(config) if config else None
    raise RuntimeError("AI_PROVIDER must be nvidia, groq, or groq-zdr.")
