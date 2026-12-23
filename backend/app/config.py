from dataclasses import dataclass
from os import environ


@dataclass(frozen=True)
class Settings:
    project_id: str
    cors_origins: tuple[str, ...]
    emulator: bool
    browser_workspaces: bool

    @classmethod
    def from_env(cls):
        project_id = environ.get("FIREBASE_PROJECT_ID", "").strip()
        auth_host = environ.get("FIREBASE_AUTH_EMULATOR_HOST")
        db_host = environ.get("FIRESTORE_EMULATOR_HOST")
        browser_workspaces = environ.get("LOCAL_BROWSER_WORKSPACES") == "1"
        if not project_id:
            raise RuntimeError("Set FIREBASE_PROJECT_ID.")
        emulator = bool(db_host)
        hosts = (db_host,) if browser_workspaces else (db_host, auth_host)
        if (browser_workspaces or db_host or auth_host or project_id.startswith("demo-")) and not (
            project_id.startswith("demo-")
            and all(host and host.startswith(("127.0.0.1:", "localhost:")) and host.rsplit(":", 1)[-1].isdigit()
                    for host in hosts)
        ):
            raise RuntimeError("Local mode requires loopback Firebase emulators and a demo- project ID.")
        origins = tuple(
            origin.strip() for origin in environ.get("CORS_ORIGINS", "").split(",") if origin.strip()
        )
        if any(origin == "*" for origin in origins):
            raise RuntimeError("Set explicit CORS origins.")
        return cls(project_id, origins, emulator, browser_workspaces)
