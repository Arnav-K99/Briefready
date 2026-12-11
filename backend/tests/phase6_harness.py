"""Run the production Brief API against loopback emulators with a scripted model."""
from datetime import timedelta
import os

from app.main import create_app
from app.repositories import analysis_runs
from brief_model import BriefModel


def factory():
    if os.environ.get("FIREBASE_PROJECT_ID") != "demo-briefready":
        raise RuntimeError("The Phase 6 browser harness requires demo-briefready.")
    if not os.environ.get("FIREBASE_AUTH_EMULATOR_HOST") or not os.environ.get("FIRESTORE_EMULATOR_HOST"):
        raise RuntimeError("The Phase 6 browser harness requires both Firebase emulators.")
    analysis_runs.MIN_INTERVAL = timedelta(0)
    return create_app(BriefModel())
