from contextlib import asynccontextmanager
from uuid import uuid4

import firebase_admin
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from firebase_admin import firestore
from google.api_core.exceptions import GoogleAPIError
from google.auth.credentials import AnonymousCredentials

from app.api.body_limit import BodyLimit
from app.api.projects import router
from app.config import Settings


def create_app() -> FastAPI:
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
            try:
                yield
            finally:
                app.state.db.close()
        finally:
            firebase_admin.delete_app(firebase)

    app = FastAPI(title="BriefReady API", version="0.2.0", lifespan=lifespan)
    app.add_middleware(BodyLimit)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(settings.cors_origins),
        allow_methods=["GET", "POST"],
        allow_headers=["Authorization", "Content-Type", "Idempotency-Key"],
    )
    app.include_router(router)

    @app.get("/health", tags=["service"])
    def health():
        return {"status": "ok"}

    @app.exception_handler(RequestValidationError)
    async def invalid_request(_request: Request, error: RequestValidationError):
        # FastAPI's default includes raw field values. Client text stays out of errors.
        fields = [{"location": item["loc"], "type": item["type"]} for item in error.errors()]
        return JSONResponse(
            {"detail": {"code": "invalid_request", "message": "Check the project title, request and attachments.", "fields": fields}},
            status_code=422,
        )

    @app.exception_handler(GoogleAPIError)
    async def firestore_unavailable(_request: Request, _error: GoogleAPIError):
        return JSONResponse(
            {"detail": {"code": "storage_unavailable", "message": "Saved projects are temporarily unavailable."}},
            status_code=503,
        )

    return app
