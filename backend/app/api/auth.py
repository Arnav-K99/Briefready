import re
from hashlib import sha256
from typing import Annotated

from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from firebase_admin import auth
from firebase_admin.exceptions import FirebaseError

from app.schemas import Identity

bearer = HTTPBearer(auto_error=False)


def authentication_required() -> HTTPException:
    return HTTPException(
        401,
        detail={"code": "authentication_required", "message": "Sign in to access saved projects."},
        headers={"WWW-Authenticate": "Bearer"},
    )


def current_user(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
) -> Identity:
    if request.app.state.browser_workspaces:
        token = credentials and re.fullmatch(r"workspace\.([a-f0-9]{64})", credentials.credentials)
        if token is None or request.client is None or request.client.host not in {"127.0.0.1", "::1"}:
            raise HTTPException(401, detail={"message": "Open this project from your local browser workspace."})
        return Identity(uid="workspace-" + sha256(bytes.fromhex(token[1])).hexdigest())
    if credentials is None:
        raise authentication_required()
    try:
        claims = auth.verify_id_token(
            credentials.credentials, app=request.app.state.firebase, check_revoked=True,
        )
    except auth.CertificateFetchError:
        raise HTTPException(503, detail={"code": "auth_unavailable", "message": "Sign-in verification is temporarily unavailable."}) from None
    except (ValueError, auth.InvalidIdTokenError, auth.ExpiredIdTokenError,
            auth.RevokedIdTokenError, auth.UserDisabledError, auth.UserNotFoundError):
        raise authentication_required() from None
    except FirebaseError:
        raise HTTPException(503, detail={"code": "auth_unavailable", "message": "Sign-in verification is temporarily unavailable."}) from None
    return Identity(uid=claims["uid"], email=claims.get("email"))
