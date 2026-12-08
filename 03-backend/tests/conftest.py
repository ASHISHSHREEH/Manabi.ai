from __future__ import annotations

import os
import sys
from pathlib import Path

# Hermetic tests: never connect to a real/cloud database. The app reads DATABASE_URL at
# import time and the TestClient lifespan calls create_all + bootstrap against it, so a
# .env pointing at Neon would otherwise run the suite against production. Force a local
# throwaway SQLite BEFORE any app module imports. `setdefault` lets an explicit env
# override win (e.g. CI pointing at a disposable Postgres), and config's load_dotenv runs
# with override=False so it won't clobber this.
os.environ.setdefault("DATABASE_URL", "sqlite:///./_pytest_lifespan.db")

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.services.rate_limit import reset_rate_limiters


@pytest.fixture(autouse=True)
def _reset_rate_limiters():
    """Rate limiters are process-wide singletons; reset them before each test so
    cumulative request counts across cases don't trip production thresholds."""
    reset_rate_limiters()
    yield
