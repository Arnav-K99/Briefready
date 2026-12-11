from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send


class BodyLimit:
    # Bounds the wire body, including JSON escaping overhead.
    def __init__(self, app: ASGIApp, max_bytes: int = 2 * 1024 * 1024):
        self.app = app
        self.max_bytes = max_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["method"] not in {"POST", "PUT", "PATCH"}:
            await self.app(scope, receive, send)
            return

        buffer: bytearray | None = bytearray()
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            chunk = message.get("body", b"")
            if len(buffer) + len(chunk) > self.max_bytes:
                response = JSONResponse(
                    {"detail": {"code": "request_too_large", "message": "The request is too large."}},
                    status_code=413,
                )
                await response(scope, receive, send)
                return
            buffer.extend(chunk)
            if not message.get("more_body", False):
                break

        async def replay():
            nonlocal buffer
            if buffer is None:
                return await receive()
            body = bytes(buffer)
            buffer = None
            return {"type": "http.request", "body": body, "more_body": False}

        await self.app(scope, replay, send)
