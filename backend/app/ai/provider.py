import asyncio
from dataclasses import dataclass, field
from os import environ
from typing import Protocol
from urllib.parse import urlsplit

from openai import APIConnectionError, APIStatusError, AsyncOpenAI, OpenAIError
import httpx

from .timing import NVIDIA_REQUEST_TIMEOUT


class ModelUnavailable(Exception):
    pass


class Model(Protocol):
    async def complete(self, system: str, payload: str) -> str: ...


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


class NVIDIA:
    def __init__(self, config: NVIDIAConfig, client: AsyncOpenAI | None = None):
        self.model = config.model
        self.client = client or AsyncOpenAI(
            api_key=config.api_key, base_url=config.base_url,
            timeout=httpx.Timeout(NVIDIA_REQUEST_TIMEOUT, connect=8.0), max_retries=0,
        )

    async def close(self):
        await self.client.close()

    async def complete(self, system: str, payload: str) -> str:
        for attempt in range(2):
            delay = 0.35
            try:
                completion = await self.client.chat.completions.create(
                    model=self.model,
                    messages=[{"role": "system", "content": system}, {"role": "user", "content": payload}],
                    max_tokens=8192,
                    temperature=0.2,
                    stream=False,
                    extra_body={"chat_template_kwargs": {"enable_thinking": False}},
                )
                if not completion.choices or completion.choices[0].finish_reason != "stop":
                    return ""
                return completion.choices[0].message.content or ""
            except APIStatusError as error:
                retry = error.status_code >= 500
                if error.status_code == 429:
                    retry_after = error.response.headers.get("retry-after", "").strip()
                    delay = float(retry_after) if retry_after.isdecimal() else 30.0
                    retry = delay <= 60.0
                    delay = max(delay, 1.0)
            except APIConnectionError:
                retry = True
            except OpenAIError:
                retry = False
            if not retry or attempt == 1:
                raise ModelUnavailable("NVIDIA inference is unavailable.")
            await asyncio.sleep(delay)
        raise ModelUnavailable("NVIDIA inference is unavailable.")
