"""Many students at once must wait in line, not freeze the server."""
import asyncio

from app.database import MAX_DB_CONNECTIONS
from app.services.load_gate import MAX_ACTIVE_LOGINS, MAX_ACTIVE_REQUESTS, LoadGateMiddleware


def _busiest_moment(paths: list[str]) -> dict[str, int]:
    """Send every path at once and return how many of each were running together."""
    running: dict[str, int] = {}
    busiest: dict[str, int] = {}

    async def slow_app(scope, receive, send):
        path = scope["path"]
        running[path] = running.get(path, 0) + 1
        busiest[path] = max(busiest.get(path, 0), running[path])
        await asyncio.sleep(0.01)
        running[path] -= 1

    async def send_all():
        gate = LoadGateMiddleware(slow_app)
        await asyncio.gather(*(gate({"type": "http", "path": p}, None, None) for p in paths))

    asyncio.run(send_all())
    return busiest


def test_requests_never_outnumber_database_connections():
    busiest = _busiest_moment(["/api/v1/attempts"] * 60)
    assert busiest["/api/v1/attempts"] == MAX_ACTIVE_REQUESTS < MAX_DB_CONNECTIONS


def test_logins_wait_for_each_other():
    busiest = _busiest_moment(["/api/v1/auth/login"] * 20)
    assert busiest["/api/v1/auth/login"] == MAX_ACTIVE_LOGINS


def test_health_check_never_waits():
    busiest = _busiest_moment(["/api/v1/attempts"] * 60 + ["/health"] * 20)
    assert busiest["/health"] == 20
