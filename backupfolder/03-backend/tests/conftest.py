from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.services.rate_limit import reset_rate_limiters


@pytest.fixture(autouse=True)
def _reset_rate_limiters():
    """Rate limiters are process-wide singletons; reset them before each test so
    cumulative request counts across cases don't trip production thresholds."""
    reset_rate_limiters()
    yield
