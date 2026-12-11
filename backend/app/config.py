from dataclasses import dataclass
from os import environ


@dataclass(frozen=True)
class Settings:
    project_id: str
    cors_origins: tuple[str, ...]
    emulator: bool

    @classmethod
    def from_env(cls):
        project_id = environ.get("FIREBASE_PROJECT_ID", "").strip()
        emulator_hosts = [environ.get(name) for name in (
            "FIREBASE_AUTH_EMULATOR_HOST", "FIRESTORE_EMULATOR_HOST"
        )]
        if not project_id:
            raise RuntimeError("Set FIREBASE_PROJECT_ID.")
        if any(emulator_hosts) and not (
            all(emulator_hosts)
            and project_id.startswith("demo-")
            and all(host.startswith(("127.0.0.1:", "localhost:")) and host.rsplit(":", 1)[-1].isdigit()
                    for host in emulator_hosts if host)
        ):
            raise RuntimeError("Local mode requires both loopback Firebase emulators and a demo- project ID.")
        if project_id.startswith("demo-") and not all(emulator_hosts):
            raise RuntimeError("A demo- project ID requires both Firebase emulators.")
        origins = tuple(
            origin.strip() for origin in environ.get("CORS_ORIGINS", "").split(",") if origin.strip()
        )
        if any(origin == "*" for origin in origins):
            raise RuntimeError("Set explicit CORS origins.")
        return cls(project_id, origins, all(emulator_hosts))
