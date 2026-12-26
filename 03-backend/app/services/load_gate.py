"""Makes requests wait their turn instead of overloading the server.

Without this, about 50 students at once freeze the API for good: every request holds a
database connection while it waits for a worker thread, and the requests that could give a
connection back are waiting for the same threads. A request waiting here holds nothing.
"""
from __future__ import annotations

import asyncio

from app.database import MAX_DB_CONNECTIONS

# Fewer than the connections, so /health and the error log always find a free one.
MAX_ACTIVE_REQUESTS = MAX_DB_CONNECTIONS - 5
# Checking a password is heavy CPU work. A few at a time finish just as fast overall, and the
# rest of the app keeps answering meanwhile.
MAX_ACTIVE_LOGINS = 2
_PASSWORD_PATHS = {"/api/v1/auth/login", "/api/v1/auth/register"}


class LoadGateMiddleware:
    def __init__(self, app) -> None:
        self.app = app
        self._requests = asyncio.Semaphore(MAX_ACTIVE_REQUESTS)
        self._logins = asyncio.Semaphore(MAX_ACTIVE_LOGINS)

    async def __call__(self, scope, receive, send) -> None:
        # Render restarts the server when /health is slow, so it never waits in line.
        if scope["type"] != "http" or scope["path"] == "/health":
            await self.app(scope, receive, send)
        elif scope["path"] in _PASSWORD_PATHS:
            async with self._logins, self._requests:
                await self.app(scope, receive, send)
        else:
            async with self._requests:
                await self.app(scope, receive, send)
