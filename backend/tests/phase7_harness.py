"""Run production graph routes against loopback emulators and a scripted model."""
from datetime import timedelta
import os

from app.main import create_app
from app.repositories import analysis_runs
from dependency_model import DependencyModel


def factory():
    if os.environ.get("FIREBASE_PROJECT_ID") != "demo-briefready":
        raise RuntimeError("The Phase 7 browser harness requires demo-briefready.")
    if not os.environ.get("FIRESTORE_EMULATOR_HOST") or (
        os.environ.get("LOCAL_SHARED_WORKSPACE") != "1" and not os.environ.get("FIREBASE_AUTH_EMULATOR_HOST")
    ):
        raise RuntimeError("The Phase 7 browser harness requires both Firebase emulators.")
    analysis_runs.MIN_INTERVAL = timedelta(0)
    return create_app(DependencyModel(functional_listing=True))
