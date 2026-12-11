import asyncio
import logging

from google.api_core.exceptions import GoogleAPIError

from app.ai.graph import analyze
from app.ai.models import Conflict, Source, Stage
from app.ai.provider import Model, ModelUnavailable
from app.ai.timing import ANALYSIS_TIMEOUT
from app.ai.validation import InvalidAgentOutput, stable_id
from app.repositories.analysis_runs import RunStore
from app.repositories.projects import Projects

logger = logging.getLogger(__name__)


class LeaseLost(Exception):
    pass


class AnalysisWorker:
    def __init__(self, model: Model, projects: Projects, store: RunStore):
        self.model = model
        self.projects = projects
        self.store = store

    async def run(self) -> None:
        while True:
            try:
                job = await asyncio.to_thread(self.store.claim_next)
                if job:
                    await self.process(*job)
                    continue
            except GoogleAPIError:
                # No client text, response bodies, or credential-bearing exceptions.
                logger.warning("Analysis worker storage temporarily unavailable.")
            await asyncio.sleep(1)

    async def process(self, run_id: str, record: dict) -> None:
        attempt = record["attempt"]

        async def progress(stage: Stage):
            alive = await asyncio.to_thread(self.store.update, run_id, attempt, {"stage": stage})
            if not alive:
                raise LeaseLost

        updates: dict
        try:
            async with asyncio.timeout(ANALYSIS_TIMEOUT):
                project = await asyncio.to_thread(self.projects.get, record["owner_uid"], record["project_id"])
                if project is None:
                    raise LookupError
                sources = [Source(id="request", text=project.request)]
                sources.extend(Source(id=f"document-{i}", text=item.text)
                               for i, item in enumerate(project.documents, start=1))
                for response in record.get("client_responses", []):
                    question, answer = response["question"], response["answer"]
                    sources.append(Source(
                        id=stable_id("response", question["id"], answer), text=answer, question=question["question"],
                    ))
                sources.extend(Source(id=f"update-{index}", text=update)
                               for index, update in enumerate(record.get("client_updates", []), start=1))
                known, targets = add_clarification_sources(sources, record)
                result = await analyze(
                    self.model, sources, progress, clarification_targets=targets, known_conflicts=known,
                )
                result_json = result.model_dump_json()
                if len(result_json.encode("utf-8")) > 750_000:
                    raise InvalidAgentOutput("Analysis exceeded the result limit.")
                updates = {
                    "status": "contradiction_detected" if result.contradictions else "analysis_completed",
                    "result_json": result_json,
                }
        except LeaseLost:
            return
        except InvalidAgentOutput:
            updates = {"status": "invalid_agent_output"}
        except (ModelUnavailable, TimeoutError):
            updates = {"status": "model_unavailable"}
        except GoogleAPIError:
            # Leave the lease for recovery by a later worker.
            raise
        except Exception:
            logger.error("Analysis job failed internally.")
            updates = {"status": "analysis_failed"}
        await asyncio.to_thread(self.store.update, run_id, attempt, updates, done=True)


def add_clarification_sources(sources: list[Source], record: dict):
    known = {item["id"]: Conflict.model_validate(item) for item in record.get("known_conflicts", [])}
    answers = {f"clarification-{i}": answer for i, answer in enumerate(record.get("clarifications", []), start=1)}
    active_sources = {item.id for item in sources}
    # Editing a question response retires that source from the next analysis.
    # Clarifications that depended on a retired source remain in the audit record.
    while True:
        usable = {key: item for key, item in answers.items() if item["conflict_id"] in known}
        live = active_sources | usable.keys()
        retained = {key: item for key, item in known.items() if {item.first.source_id, item.second.source_id} <= live}
        if len(retained) == len(known):
            break
        known = retained
    sources.extend(Source(id=key, text=item["text"]) for key, item in usable.items())
    return list(known.values()), {key: item["conflict_id"] for key, item in usable.items()}
