import asyncio
from contextlib import asynccontextmanager, suppress
from uuid import uuid4

import firebase_admin
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from firebase_admin import firestore
from google.api_core.exceptions import GoogleAPIError
from google.auth.credentials import AnonymousCredentials

from app.ai.provider import Model, configured_provider
from app.api.analysis import router as analysis_router
from app.api.body_limit import BodyLimit
from app.api.client_links import router as client_links_router
from app.api.briefs import router as briefs_router
from app.api.dependency_graphs import router as dependency_graphs_router
from app.api.projects import router
from app.api.specification import router as specification_router
from app.api.srs import router as srs_router
from app.config import Settings
from app.repositories.analysis_runs import RunStore
from app.repositories.projects import Projects
from app.services.analysis_worker import AnalysisWorker


def create_app(model: Model | None = None) -> FastAPI:
    settings = Settings.from_env()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        firebase = firebase_admin.initialize_app(
            credential=AnonymousCredentials() if settings.emulator else None,
            options={"projectId": settings.project_id, "httpTimeout": 10},
            name=f"briefready-{uuid4().hex}",
        )
        try:
            app.state.firebase = firebase
            app.state.db = firestore.client(app=firebase)
            provider = configured_provider() if model is None else None
            active_model = model if model is not None else provider
            task = None
            try:
                app.state.analysis_runs = RunStore(app.state.db)
                app.state.analysis_worker = None
                if active_model is not None:
                    worker = AnalysisWorker(active_model, Projects(app.state.db), app.state.analysis_runs)
                    app.state.analysis_worker = worker
                    task = asyncio.create_task(worker.run())
                yield
            finally:
                if task is not None:
                    task.cancel()
                    with suppress(asyncio.CancelledError):
                        await task
                if provider is not None:
                    await provider.close()
                app.state.db.close()
        finally:
            firebase_admin.delete_app(firebase)

    app = FastAPI(title="BriefReady API", version="0.7.0", lifespan=lifespan)
    app.state.shared_workspace = settings.shared_workspace
    app.add_middleware(BodyLimit)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(settings.cors_origins),
        allow_methods=["GET", "POST", "PATCH", "DELETE"],
        allow_headers=["Authorization", "Content-Type", "Idempotency-Key"],
    )
    app.include_router(router)
    app.include_router(analysis_router)
    if settings.client_links:
        app.include_router(client_links_router)
    app.include_router(specification_router)
    app.include_router(srs_router)
    app.include_router(briefs_router)
    app.include_router(dependency_graphs_router)

    @app.get("/health", tags=["service"])
    def health():
        return {"status": "ok"}

    @app.exception_handler(RequestValidationError)
    async def invalid_request(_request: Request, error: RequestValidationError):
        # FastAPI's default includes raw field values. Client text stays out of errors.
        fields = [{"location": item["loc"], "type": item["type"]} for item in error.errors()]
        message = (
            "Choose a saved project and confirm external processing."
            if _request.url.path == "/api/v1/analyze" else "Check the request fields."
        )
        return JSONResponse(
            {"detail": {"code": "invalid_request", "message": message, "fields": fields}},
            status_code=422,
        )

    @app.exception_handler(GoogleAPIError)
    async def firestore_unavailable(_request: Request, _error: GoogleAPIError):
        return JSONResponse(
            {"detail": {"code": "storage_unavailable", "message": "Saved projects are temporarily unavailable."}},
            status_code=503,
        )

    return app
