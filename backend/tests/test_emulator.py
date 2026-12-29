from os import environ
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient

from app.main import create_app

if not (
    environ.get("FIREBASE_PROJECT_ID", "").startswith("demo-")
    and environ.get("FIREBASE_AUTH_EMULATOR_HOST")
    and environ.get("FIRESTORE_EMULATOR_HOST")
):
    pytest.skip("Run with the local Auth and Firestore emulators.", allow_module_level=True)


@pytest.fixture(scope="module")
def api():
    with TestClient(create_app()) as client:
        yield client


def register():
    host = environ["FIREBASE_AUTH_EMULATOR_HOST"]
    response = httpx.post(
        f"http://{host}/identitytoolkit.googleapis.com/v1/accounts:signUp",
        params={"key": "demo-briefready-local-key"},
        json={"email": f"{uuid4().hex}@example.test", "password": "Local-only-password1", "returnSecureToken": True},
    )
    response.raise_for_status()
    return response.json()


def authorization(user):
    return {"Authorization": f"Bearer {user['idToken']}"}


def store_url():
    return (
        f"http://{environ['FIRESTORE_EMULATOR_HOST']}/v1/projects/"
        f"{environ['FIREBASE_PROJECT_ID']}/databases/(default)/documents"
    )


def test_health_and_token_verification(api):
    assert api.get("/health").json() == {"status": "ok"}
    for headers in ({}, {"Authorization": "Bearer not-a-token"}):
        response = api.get("/api/v1/projects", headers=headers)
        assert response.status_code == 401
        assert response.json()["detail"]["code"] == "authentication_required"

    user = register()
    identity = api.get("/api/v1/me", headers=authorization(user))
    assert identity.json() == {"uid": user["localId"], "email": user["email"]}

    auth_host = environ["FIREBASE_AUTH_EMULATOR_HOST"]
    deleted = httpx.post(
        f"http://{auth_host}/identitytoolkit.googleapis.com/v1/accounts:delete",
        params={"key": "demo-briefready-local-key"},
        json={"idToken": user["idToken"]},
    )
    deleted.raise_for_status()
    assert api.get("/api/v1/me", headers=authorization(user)).status_code == 401


def test_owner_persistence_pagination_and_rules(api):
    owner, outsider = register(), register()
    owner_auth, outsider_auth = authorization(owner), authorization(outsider)
    payload = {
        "title": " Neighbourhood Market ",
        "request": "  Keep the client’s wording.\nInclude a vendor directory.",
        "documents": [{"name": "notes.txt", "text": "Café menu", "size": 13}],
    }
    first = api.post("/api/v1/projects", json=payload, headers=owner_auth)
    assert first.status_code == 201, first.text
    saved = first.json()
    assert saved["request"] == payload["request"]
    assert saved["title"] == "Neighbourhood Market"
    assert saved["documents"][0]["size"] == len("Café menu".encode())
    assert "owner_uid" not in saved

    second = api.post("/api/v1/projects", json={**payload, "title": "Second project"}, headers=owner_auth)
    assert second.status_code == 201
    first_page = api.get("/api/v1/projects?limit=1", headers=owner_auth).json()
    second_page = api.get("/api/v1/projects", params={"limit": 1, "after": first_page["next_cursor"]}, headers=owner_auth).json()
    assert {first_page["items"][0]["id"], second_page["items"][0]["id"]} == {saved["id"], second.json()["id"]}
    assert second_page["next_cursor"] is None
    assert "request" not in first_page["items"][0]
    assert api.get("/api/v1/projects", headers=outsider_auth).json()["items"] == []

    document = f"/projects/{saved['id']}"
    assert api.get(f"/api/v1{document}", headers=owner_auth).json() == saved
    assert api.get(f"/api/v1{document}", headers=outsider_auth).status_code == 404

    url = store_url()
    assert httpx.get(url + document, headers=owner_auth).status_code == 200
    assert httpx.get(url + document, headers=outsider_auth).status_code == 403
    assert httpx.get(url + document).status_code == 403
    assert httpx.get(url + "/projects", headers=owner_auth).status_code == 403
    owner_query = httpx.post(
        url + ":runQuery",
        headers=owner_auth,
        json={"structuredQuery": {
            "from": [{"collectionId": "projects"}],
            "where": {"fieldFilter": {
                "field": {"fieldPath": "owner_uid"}, "op": "EQUAL",
                "value": {"stringValue": owner["localId"]},
            }},
        }},
    )
    assert owner_query.status_code == 200
    assert len(owner_query.json()) == 2
    assert httpx.delete(url + document, headers=owner_auth).status_code == 403
    assert httpx.patch(url + document, headers=owner_auth, json={
        "fields": {"owner_uid": {"stringValue": outsider["localId"]}},
    }).status_code == 403

    profile = url + f"/users/{owner['localId']}"
    assert httpx.get(profile, headers=owner_auth).json()["fields"]["email"]["stringValue"] == owner["email"]
    assert httpx.get(profile, headers=outsider_auth).status_code == 403


def test_request_limits_and_cors(api):
    headers = authorization(register())
    private_text = "private source text"
    for payload in (
        {"title": "Project", "request": private_text, "owner_uid": "spoofed"},
        {"title": "Project", "request": "   "},
        {"title": "Project", "request": "x" * 20001},
        {"title": "Project", "request": "valid", "documents": [
            {"name": "notes.txt", "text": "é" * 33000, "size": 3},
        ]},
    ):
        response = api.post("/api/v1/projects", json=payload, headers=headers)
        assert response.status_code == 422
        assert private_text not in response.text
    response = api.post("/api/v1/projects", content=b"x" * (2 * 1024 * 1024 + 1), headers=headers)
    assert response.status_code == 413

    for origin, allowed in (("http://127.0.0.1:5173", True), ("https://untrusted.example", False)):
        response = api.options("/api/v1/projects", headers={
            "Origin": origin, "Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": "Authorization",
        })
        assert (response.headers.get("access-control-allow-origin") == origin) == allowed


def test_save_can_be_retried_without_duplicate_projects(api):
    owner = register()
    headers = {**authorization(owner), "Idempotency-Key": uuid4().hex}
    payload = {"title": "Exact project", "request": "Build an accessible directory."}
    first = api.post("/api/v1/projects", json=payload, headers=headers)
    replay = api.post("/api/v1/projects", json=payload, headers=headers)
    assert first.status_code == replay.status_code == 201
    assert first.json() == replay.json()
    conflict = api.post("/api/v1/projects", json={**payload, "title": "Different project"}, headers=headers)
    assert conflict.status_code == 409
    assert len(api.get("/api/v1/projects", headers=headers).json()["items"]) == 1


def test_only_configured_frontend_origin_gets_auth_preflight(api):
    headers = {
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "authorization, content-type",
    }
    configured = "http://127.0.0.1:5173"
    route = "/api/v1/projects"
    allowed = api.options(route, headers={**headers, "Origin": configured})
    denied = api.options(route, headers={**headers, "Origin": "https://foreign-app.example"})
    assert allowed.status_code == 200
    assert allowed.headers["access-control-allow-origin"] == configured
    assert denied.status_code == 400
    assert "access-control-allow-origin" not in denied.headers


def test_saved_project_rename_and_delete(api):
    owner_headers = authorization(register())
    outsider_headers = authorization(register())
    payload = {"title": "Original name", "request": "Build a vendor directory."}
    response = api.post("/api/v1/projects", json=payload, headers=owner_headers)
    assert response.status_code == 201
    project_path = f"/api/v1/projects/{response.json()['id']}"

    rename = {"title": "  New name  "}
    assert api.patch(project_path, headers=outsider_headers, json=rename).status_code == 404
    assert api.delete(project_path, headers=outsider_headers).status_code == 404
    assert api.patch(project_path, headers=owner_headers, json={"title": "  "}).status_code == 422
    response = api.patch(project_path, headers=owner_headers, json=rename)
    assert response.status_code == 200
    assert response.json()["title"] == "New name"
    assert api.get(project_path, headers=owner_headers).json()["title"] == "New name"
    assert api.get("/api/v1/projects", headers=owner_headers).json()["items"] == [response.json()]

    assert api.delete(project_path, headers=owner_headers).status_code == 200
    assert api.get(project_path, headers=owner_headers).status_code == 404
    assert api.get("/api/v1/projects", headers=owner_headers).json()["items"] == []


def test_legacy_shared_project_is_private_to_its_owner(api):
    owner = authorization(register())
    outsider = authorization(register())
    saved = api.post("/api/v1/projects", headers=owner, json={
        "title": "Legacy shared project", "request": "Build a vendor directory.", "shared": True,
    })
    assert saved.status_code == 201
    assert saved.json()["shared"] is False
    project_id = saved.json()["id"]
    path = f"/api/v1/projects/{project_id}"

    # Existing production documents can still carry the old flag.
    record = api.app.state.db.collection("projects").document(project_id)
    record.update({"shared": True})

    params = {"shared": True}
    assert api.get("/api/v1/projects", headers=outsider, params=params).json()["items"] == []
    assert api.get(path, headers=outsider, params=params).status_code == 404
    assert api.patch(path, headers=outsider, json={"title": "Renamed by outsider"}).status_code == 404
    assert api.delete(path, headers=outsider).status_code == 404
    for section in ("analysis-runs/latest", "specification", "brief", "srs", "dependency-graph"):
        assert api.get(f"/api/v1/{section}/{project_id}", headers=outsider).status_code == 404
    assert api.post(f"/api/v1/client-links/project/{project_id}", headers=outsider, json={"days": 3}).status_code == 404

    own = api.get("/api/v1/projects", headers=owner).json()["items"]
    assert [project["id"] for project in own] == [project_id]
    assert api.get(path, headers=owner).json()["title"] == "Legacy shared project"
    assert record.get().get("shared") is True
    link = api.post(f"/api/v1/client-links/project/{project_id}", headers=owner, json={"days": 3})
    assert link.status_code == 201
    client_visit = api.get("/api/v1/client-links/answers", headers={"Authorization": f"Bearer {link.json()['token']}"})
    assert client_visit.status_code == 409
    assert client_visit.json()["detail"]["message"] == "The project has no analysis yet."
