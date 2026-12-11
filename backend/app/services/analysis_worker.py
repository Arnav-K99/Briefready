import asyncio
import logging

from google.api_core.exceptions import GoogleAPIError

from app.ai.graph import analyze
from app.ai.models import Conflict, Source, Stage
from app.ai.provider import Model, ModelUnavailable
from app.ai.validation import InvalidAgentOutput
from app.repositories.analysis_runs import RunStore
from app.repositories.projects import Projects

logger = logging.getLogger(__name__)
ANALYSIS_TIMEOUT = 145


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
                targets = {}
                for i, answer in enumerate(record.get("clarifications", []), start=1):
                    source_id = f"clarification-{i}"
                    sources.append(Source(id=source_id, text=answer["text"]))
                    targets[source_id] = answer["conflict_id"]
                result = await analyze(
                    self.model, sources, progress, clarification_targets=targets,
                    known_conflicts=[Conflict.model_validate(item) for item in record.get("known_conflicts", [])],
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
