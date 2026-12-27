from dataclasses import dataclass
from os import environ


@dataclass(frozen=True)
class Settings:
    project_id: str
    cors_origins: tuple[str, ...]
    emulator: bool
    shared_workspace: bool = False
    client_links: bool = False

    @classmethod
    def from_env(cls):
        project_id = environ.get("FIREBASE_PROJECT_ID", "").strip()
        shared = environ.get("LOCAL_SHARED_WORKSPACE") == "1"
        auth_host = environ.get("FIREBASE_AUTH_EMULATOR_HOST")
        db_host = environ.get("FIRESTORE_EMULATOR_HOST")
        hosts = (db_host,) if shared else (db_host, auth_host)
        if not project_id:
            raise RuntimeError("Set FIREBASE_PROJECT_ID.")
        if (shared or db_host or auth_host or project_id.startswith("demo-")) and not (
            project_id.startswith("demo-")
            and all(host and host.startswith(("127.0.0.1:", "localhost:"))
                    and host.rsplit(":", 1)[-1].isdigit() for host in hosts)
        ):
            raise RuntimeError("Local mode requires loopback Firebase emulators and a demo- project ID.")
        origins = tuple(
            origin.strip() for origin in environ.get("CORS_ORIGINS", "").split(",") if origin.strip()
        )
        if any(origin == "*" for origin in origins):
            raise RuntimeError("Set explicit CORS origins.")
        return cls(project_id, origins, bool(db_host), shared,
                   bool(db_host) or environ.get("CLIENT_LINKS_ENABLED", "1") == "1")
