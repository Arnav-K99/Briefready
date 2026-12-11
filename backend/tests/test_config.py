import pytest

from app.config import Settings


@pytest.mark.parametrize("project_id,auth_host,store_host", [
    ("prod-briefready", "127.0.0.1:9099", "127.0.0.1:8080"),
    ("demo-briefready", "127.0.0.1:9099", None),
    ("demo-briefready", None, None),
    ("demo-briefready", "http://127.0.0.1:9099", "127.0.0.1:8080"),
])
def test_rejects_mixed_or_invalid_emulator_configuration(monkeypatch, project_id, auth_host, store_host):
    monkeypatch.setenv("FIREBASE_PROJECT_ID", project_id)
    for name, value in (("FIREBASE_AUTH_EMULATOR_HOST", auth_host), ("FIRESTORE_EMULATOR_HOST", store_host)):
        if value is None:
            monkeypatch.delenv(name, raising=False)
        else:
            monkeypatch.setenv(name, value)
    with pytest.raises(RuntimeError):
        Settings.from_env()
