"""Asks Google Gemini for one explanation. Knows nothing about students or the database."""
from __future__ import annotations

import asyncio
import time
from dataclasses import dataclass, field

import httpx
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app import config

_URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
_TIMEOUT_SEC = 25.0
# Includes the model's hidden thinking, which is billed as output.
MAX_OUTPUT_TOKENS = 4096
# Google limits requests per minute and per day. A student waits in line for the minute limit;
# no new try starts after this long.
_MAX_WAIT_SEC = 65.0
# How long to leave a model alone when Google does not say, or when its day is used up.
_MINUTE_PAUSE_SEC = 30.0
_DAY_PAUSE_SEC = 3600.0
# When a model has not answered after this long, the next one is asked too and the first usable
# answer wins. The slow model is then asked last for a while.
_SLOW_AFTER_SEC = 5.0
_SLOW_MODEL_SEC = 600.0
# Google often answers "overloaded" for a few seconds, also to people far under their limits.
# How long to wait before each new try of the same model.
_BUSY_STATUS = {500, 502, 503, 504}
_BUSY_WAITS_SEC = (2.0, 4.0, 8.0, 16.0)
# Google may bill a request we stopped waiting for without telling us, so count a normal one.
_UNSEEN_TOKENS = (1000, 800)

# US dollars per million tokens (input, output), from Google's price list for 2027.
_PRICES = {
    "gemini-3.8-flash": (1.50, 7.50),
    "gemini-3.5-flash-lite": (0.30, 2.50),
    "gemini-3.1-pro-preview": (2.00, 12.00),
    "gemini-4-carbon": (4.00, 20.00),
}
# A model missing from the list is counted at the highest price, never as free.
_UNKNOWN_PRICE = (4.00, 20.00)

_paused_until: dict[str, float] = {}
_slow_until: dict[str, float] = {}


class ExplanationText(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    your_choice: str = Field(max_length=3000)
    correct_choice: str = Field(min_length=1, max_length=3000)
    remember: str = Field(min_length=1, max_length=1500)
    doubt: str = Field(max_length=1500)


_SCHEMA = {
    "type": "object",
    "properties": {name: {"type": "string"} for name in ExplanationText.model_fields},
    "required": list(ExplanationText.model_fields),
}


@dataclass
class AiReply:
    """``text`` is None when no model gave a usable answer. The tokens and cost cover every
    model that was tried, because an unusable answer is billed too."""
    text: ExplanationText | None = None
    model: str = ""
    input_tokens: int = 0
    output_tokens: int = 0
    cost_usd: float = 0.0
    problem: str = ""
    # Models that kept the student waiting or failed, even when another one answered.
    trouble: list[str] = field(default_factory=list)
    # Set when Google's limits are why there is no text.
    minute_limit: bool = False
    day_limit: bool = False
    # Set when Google was overloaded and no limit is involved.
    google_busy: bool = False
    # Set when the prepaid credit for the key is empty. Google then refuses every model.
    no_credit: bool = False


@dataclass
class _Busy:
    """A model that answered "overloaded" to this question."""
    problem: str = ""
    tries: int = 0
    try_again_at: float = 0.0


def cost_usd(model: str, input_tokens: int, output_tokens: int) -> float:
    price_in, price_out = _PRICES.get(model, _UNKNOWN_PRICE)
    return (input_tokens * price_in + output_tokens * price_out) / 1_000_000


def new_client() -> httpx.AsyncClient:
    return httpx.AsyncClient(timeout=_TIMEOUT_SEC)


async def explain(instructions: str, question: str) -> AiReply:
    """Get one usable explanation from the configured models, waiting in line while they are
    over their limit per minute."""
    reply = AiReply()
    body = {
        "systemInstruction": {"parts": [{"text": instructions}]},
        "contents": [{"role": "user", "parts": [{"text": question}]}],
        "generationConfig": {
            "maxOutputTokens": MAX_OUTPUT_TOKENS,
            "thinkingConfig": {"thinkingLevel": "LOW"},
            "responseMimeType": "application/json",
            "responseJsonSchema": _SCHEMA,
        },
    }
    give_up_at = time.monotonic() + _MAX_WAIT_SEC
    waiting = list(config.TUTOR_MODELS)  # models that may still answer this question
    failed: list[str] = []
    busy: dict[str, _Busy] = {}

    def ready_at(model: str) -> float:
        again = busy[model].try_again_at if model in busy else 0.0
        return max(_paused_until.get(model, 0.0), again)

    async with new_client() as client:
        while waiting:
            now = time.monotonic()
            ready = [m for m in waiting if ready_at(m) <= now]
            ready.sort(key=lambda m: _slow_until.get(m, 0.0) > now)
            if await _ask_in_turn(client, ready, body, reply, failed, busy):
                return reply
            if reply.no_credit:
                reply.problem = "; ".join(failed)
                return reply
            waiting = [m for m in waiting if not any(f.startswith(f"{m}: ") for f in failed)]
            next_try = min((ready_at(m) for m in waiting), default=give_up_at)
            if next_try >= give_up_at:
                break
            await asyncio.sleep(max(0.0, next_try - time.monotonic()))

    # The pause is longer than any wait in line only when the day is used up.
    now = time.monotonic()
    limited = [m for m in waiting if _paused_until.get(m, 0.0) > now]
    failed += [f"{m}: {busy[m].problem}" for m in waiting if m not in limited and m in busy]
    reply.minute_limit = any(_paused_until[m] - now <= _MAX_WAIT_SEC for m in limited)
    reply.google_busy = bool(busy) and not reply.minute_limit
    reply.day_limit = bool(limited) and not failed and not reply.minute_limit
    reply.problem = (
        "; ".join(failed + [f"{m}: over Google's limit" for m in limited]) or "no model configured"
    )
    return reply


async def _ask_in_turn(
    client: httpx.AsyncClient,
    models: list[str],
    body: dict,
    reply: AiReply,
    failed: list[str],
    busy: dict[str, _Busy],
) -> bool:
    """Ask the models until one answers, without waiting long for a slow one. Puts the answer
    in ``reply``. A model that is overloaded goes to ``busy`` until its tries are used up; one
    that failed for another reason than a limit goes to ``failed``. Without credit no other
    model is asked."""
    left = list(models)
    running: dict[asyncio.Task, str] = {}
    try:
        while left or running:
            if left:
                model = left.pop(0)
                # Another student may have run into the limit while this one was waiting.
                if _paused_until.get(model, 0.0) > time.monotonic():
                    continue
                running[asyncio.create_task(_ask(client, model, body))] = model
            done, _ = await asyncio.wait(
                running,
                timeout=_SLOW_AFTER_SEC if left else None,
                return_when=asyncio.FIRST_COMPLETED,
            )
            if not done:
                for model in running.values():
                    _slow_until[model] = time.monotonic() + _SLOW_MODEL_SEC
                    reply.trouble.append(f"{model}: no answer after {_SLOW_AFTER_SEC:.0f} s")
            for task in done:
                model = running.pop(task)
                res, problem, kind = task.result()
                if res is not None:
                    text, problem = _read(res, model, reply)
                    if text is not None:
                        reply.text, reply.model = text, model
                        return True
                if not problem:
                    continue
                if kind == "no credit":
                    reply.no_credit = True
                    failed.append(f"{model}: {problem}")
                    left.clear()
                    continue
                now = time.monotonic()
                _slow_until[model] = now + _SLOW_MODEL_SEC
                if (line := f"{model}: {problem}") not in reply.trouble:
                    reply.trouble.append(line)
                if kind == "busy":
                    state = busy.setdefault(model, _Busy())
                    state.problem = problem
                    if state.tries < len(_BUSY_WAITS_SEC):
                        state.try_again_at = now + _BUSY_WAITS_SEC[state.tries]
                        state.tries += 1
                        continue
                failed.append(line)
        return False
    finally:
        for task, model in running.items():
            task.cancel()
            reply.cost_usd += cost_usd(model, *_UNSEEN_TOKENS)
        await asyncio.gather(*running, return_exceptions=True)


async def _ask(
    client: httpx.AsyncClient, model: str, body: dict
) -> tuple[httpx.Response | None, str, str]:
    """The model's response, or why there is none. Neither when the model is over its limit.
    Last comes "busy" when asking again soon may help, or "no credit"."""
    try:
        res = await client.post(
            _URL.format(model=model),
            json=body,
            # A header, not ?key=, so the key never lands in a logged address.
            headers={"x-goog-api-key": config.GEMINI_API_KEY},
        )
    except httpx.HTTPError as exc:
        # After a timeout the student has already waited long enough for this model.
        return None, type(exc).__name__, "" if isinstance(exc, httpx.TimeoutException) else "busy"
    if res.status_code == 429:
        # Answers to students who asked together arrive in any order.
        _paused_until[model] = max(
            _paused_until.get(model, 0.0), time.monotonic() + _pause_sec(res)
        )
        return None, "", ""
    if res.status_code != 200:
        kind = "no credit" if res.status_code == 402 else ""
        if res.status_code in _BUSY_STATUS:
            kind = "busy"
        return None, f"HTTP {res.status_code} {_error_text(res)}".strip(), kind
    return res, "", ""


def _pause_sec(res: httpx.Response) -> float:
    """How long to stay away from a model that answered 429. Google may leave out the details."""
    try:
        details = res.json()["error"]["details"]
        quotas = [v.get("quotaId", "") for d in details for v in d.get("violations", [])]
        delays = [d["retryDelay"] for d in details if "retryDelay" in d]
        # A used-up day also comes with a short retryDelay, so it has to be checked first.
        if any("PerDay" in q for q in quotas):
            return _DAY_PAUSE_SEC
        delay = float(delays[0].rstrip("s")) + 0.5
    except (ValueError, KeyError, TypeError, AttributeError, IndexError):
        return _MINUTE_PAUSE_SEC
    return min(max(delay, 1.0), _MAX_WAIT_SEC)


def _error_text(res: httpx.Response) -> str:
    """Google's own words, for the admin logs."""
    try:
        error = res.json()["error"]
        text = f"{error.get('status', '')} {error.get('message', '')}".strip()
    except (ValueError, KeyError, TypeError, AttributeError):
        return ""
    return text.replace(config.GEMINI_API_KEY, "[key]")[:200]


def _read(res: httpx.Response, model: str, reply: AiReply) -> tuple[ExplanationText | None, str]:
    """Add what the answer cost to ``reply`` and return its text, or why it is unusable."""
    try:
        data = res.json()
        usage = data.get("usageMetadata") or {}
        tokens_in = int(usage.get("promptTokenCount") or 0)
        tokens_out = int(usage.get("candidatesTokenCount") or 0) + int(
            usage.get("thoughtsTokenCount") or 0
        )
        reply.input_tokens += tokens_in
        reply.output_tokens += tokens_out
        reply.cost_usd += cost_usd(model, tokens_in, tokens_out)
        candidates = data.get("candidates") or []
        if not candidates:
            return None, "blocked by Google's filter"
        finish = candidates[0].get("finishReason")
        if finish != "STOP":
            return None, f"stopped early ({finish})"
        parts = candidates[0]["content"]["parts"]
        raw = "".join(p.get("text", "") for p in parts if not p.get("thought"))
    except (ValueError, KeyError, TypeError, AttributeError, IndexError):
        return None, "answer in an unknown shape"
    try:
        return ExplanationText.model_validate_json(raw), ""
    except ValidationError:
        return None, "answer without the expected parts"
