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
_PASSWORD_PATHS = {
    "/api/v1/auth/login",
    "/api/v1/auth/register",
    "/api/v1/account/password",
    "/api/v1/account/email",
}


class GateSlot:
    """One request's place inside the gate. A route that waits for an outside service gives
    it back meanwhile, so slow AI answers never use up the places other requests need. It
    must close its database session first, and take the place again before using it."""

    def __init__(self, gate: asyncio.Semaphore) -> None:
        self._gate = gate
        self._held = False

    async def take(self) -> None:
        if not self._held:
            await self._gate.acquire()
            self._held = True

    def give_back(self) -> None:
        if self._held:
            self._held = False
            self._gate.release()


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
            slot = scope["load_gate_slot"] = GateSlot(self._requests)
            await slot.take()
            try:
                await self.app(scope, receive, send)
            finally:
                slot.give_back()
