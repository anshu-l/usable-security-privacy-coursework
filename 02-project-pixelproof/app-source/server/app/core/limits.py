"""In-memory rate limits (docs/PRD.md section 13).

slowapi's Limiter (moving-window strategy) is the engine. Its storage is a small
`limits` backend that reads time from an injectable clock, so tests can move time
without sleeping. One uvicorn worker keeps these counters exact. Per-number OTP
limits are not here: they live in the database (app/core/otp.py) so they survive
a restart.
"""

from __future__ import annotations

import math
import threading
from collections.abc import Callable
from dataclasses import dataclass

from limits import RateLimitItem, parse
from limits.storage import MovingWindowSupport, Storage
from slowapi import Limiter

Clock = Callable[[], float]


class ClockedMemoryStorage(Storage, MovingWindowSupport):
    """Moving-window storage for `limits` driven by an injected clock."""

    STORAGE_SCHEME = ["pxpclock"]  # noqa: RUF012 - limits reads this class attribute

    def __init__(self, uri: str | None = None, clock: Clock | None = None, **options: object):
        super().__init__(uri, wrap_exceptions=False)
        if clock is None:
            raise ValueError("clock is required")
        self._clock = clock
        self._lock = threading.Lock()
        self._events: dict[str, list[float]] = {}  # newest first
        self._expiry: dict[str, float] = {}  # window length per key, for sweep()
        self._counters: dict[str, tuple[int, float]] = {}

    @property
    def base_exceptions(self) -> type[Exception]:
        return ValueError

    # Fixed-window API (unused by the moving-window strategy, kept for completeness).
    def incr(self, key: str, expiry: float, amount: int = 1) -> int:
        with self._lock:
            now = self._clock()
            count, exp = self._counters.get(key, (0, now + expiry))
            if exp <= now:
                count, exp = 0, now + expiry
            count += amount
            self._counters[key] = (count, exp)
            return count

    def get(self, key: str) -> int:
        with self._lock:
            count, exp = self._counters.get(key, (0, 0.0))
            return count if exp > self._clock() else 0

    def get_expiry(self, key: str) -> float:
        with self._lock:
            return self._counters.get(key, (0, self._clock()))[1]

    def check(self) -> bool:
        return True

    def reset(self) -> int | None:
        with self._lock:
            n = len(self._events) + len(self._counters)
            self._events.clear()
            self._expiry.clear()
            self._counters.clear()
            return n

    def clear(self, key: str) -> None:
        with self._lock:
            self._events.pop(key, None)
            self._expiry.pop(key, None)
            self._counters.pop(key, None)

    def sweep(self) -> int:
        """Drop keys whose newest event has left its window. Keys are otherwise
        pruned only when the same client returns, so one-off clients (or a
        scanner rotating addresses) would grow memory without bound."""
        with self._lock:
            now = self._clock()
            stale = [
                k
                for k, events in self._events.items()
                if not events or events[0] <= now - self._expiry.get(k, 0)
            ]
            for k in stale:
                del self._events[k]
                self._expiry.pop(k, None)
            for k in [k for k, (_, exp) in self._counters.items() if exp <= now]:
                del self._counters[k]
            return len(stale)

    def _prune(self, key: str, expiry: float, now: float) -> list[float]:
        events = [t for t in self._events.get(key, []) if t > now - expiry]
        if events:
            self._events[key] = events
        else:
            self._events.pop(key, None)
            self._expiry.pop(key, None)
        return events

    def acquire_entry(self, key: str, limit: int, expiry: int, amount: int = 1) -> bool:
        if amount > limit:
            return False
        with self._lock:
            now = self._clock()
            events = self._prune(key, expiry, now)
            if len(events) + amount > limit:
                return False
            self._events[key] = [now] * amount + events
            self._expiry[key] = max(self._expiry.get(key, 0), expiry)
            return True

    def get_moving_window(self, key: str, limit: int, expiry: int) -> tuple[float, int]:
        with self._lock:
            now = self._clock()
            events = self._prune(key, expiry, now)
            if not events:
                return now, 0
            return events[-1], len(events)


class RateLimited(Exception):
    def __init__(self, retry_after: int, name: str) -> None:
        super().__init__(name)
        self.retry_after = retry_after
        self.name = name


@dataclass(frozen=True)
class Rule:
    name: str
    limit: str
    per_ip: bool  # IP-keyed limits are multiplied in the demo profile


# Section 13 table. Names double as key prefixes.
RULES: dict[str, list[Rule]] = {
    "everything": [Rule("all", "300/minute", True)],
    "otp_request_ip": [Rule("otpreq-ip", "10/hour", True)],
    # The global OTP caps (codes actually mailed) live in the database:
    # app/core/otp.py GLOBAL_SENDS_PER_HOUR / GLOBAL_SENDS_PER_DAY.
    "otp_verify_ip": [Rule("otpver-ip", "20/10 minutes", True)],
    "onboard_ip": [Rule("onboard-ip", "5/hour", True)],
    "records_post_key": [
        Rule("rec-key-min", "60/minute", False),
        Rule("rec-key-day", "500/day", False),
    ],
    "record_get_ip": [
        Rule("recget-ip", "60/minute", True),
        # "Burst 20": no more than 20 lookups inside any 10-second span.
        Rule("recget-burst", "20/10 seconds", True),
    ],
    "key_get_ip": [Rule("keyget-ip", "60/minute", True)],
    "signed_key": [Rule("signed-key", "120/minute", False)],
}

MISS_LIMIT = "20/minute"
MISS_BLOCK_SECONDS = 300
SWEEP_INTERVAL = 60


def _scaled(limit: str, multiplier: int) -> RateLimitItem:
    item = parse(limit)
    if multiplier == 1:
        return item
    return type(item)(item.amount * multiplier, item.multiples, item.namespace)


class RateLimits:
    def __init__(self, clock: Clock, ip_multiplier: int = 1) -> None:
        self.clock = clock
        self.ip_multiplier = ip_multiplier
        self.slowapi = Limiter(
            key_func=lambda request: "",  # keys are built explicitly per rule
            strategy="moving-window",
            storage_uri="pxpclock://",
            storage_options={"clock": clock},  # type: ignore[dict-item]
        )
        self.engine = self.slowapi.limiter
        self._items: dict[str, RateLimitItem] = {}
        self._miss_blocks: dict[str, float] = {}
        self._lock = threading.Lock()
        self._global_alerted_at: float = -math.inf
        self._next_sweep: float = -math.inf

    def _item(self, rule: Rule) -> RateLimitItem:
        if rule.name not in self._items:
            mult = self.ip_multiplier if rule.per_ip else 1
            self._items[rule.name] = _scaled(rule.limit, mult)
        return self._items[rule.name]

    def _retry_after(self, item: RateLimitItem, *identifiers: str) -> int:
        stats = self.engine.get_window_stats(item, *identifiers)
        return max(1, math.ceil(stats.reset_time - self.clock()))

    def _maybe_sweep(self) -> None:
        """At most once a minute, forget idle clients (counters and miss blocks)."""
        now = self.clock()
        with self._lock:
            if now < self._next_sweep:
                return
            self._next_sweep = now + SWEEP_INTERVAL
            for ip in [ip for ip, until in self._miss_blocks.items() if until <= now]:
                del self._miss_blocks[ip]
        self.engine.storage.sweep()

    def hit(self, group: str, key: str) -> None:
        """Count one request against every rule in `group`; raise when any is exhausted."""
        self._maybe_sweep()
        rules = RULES[group]
        # Test every rule before consuming any, so a request refused by one rule
        # does not eat budget in the others.
        with self._lock:
            for rule in rules:
                item = self._item(rule)
                if not self.engine.test(item, rule.name, key):
                    raise RateLimited(self._retry_after(item, rule.name, key), rule.name)
            for rule in rules:
                self.engine.hit(self._item(rule), rule.name, key)

    # Photo ID scraping control: 20 misses in a minute blocks the IP for 5 minutes.
    def check_miss_block(self, ip: str) -> None:
        with self._lock:
            until = self._miss_blocks.get(ip)
            now = self.clock()
            if until is not None and until > now:
                raise RateLimited(max(1, math.ceil(until - now)), "miss-block")
            if until is not None:
                del self._miss_blocks[ip]

    def record_miss(self, ip: str) -> None:
        item = _scaled(MISS_LIMIT, self.ip_multiplier)
        self.engine.hit(item, "miss", ip)
        if self.engine.get_window_stats(item, "miss", ip).remaining <= 0:
            with self._lock:
                self._miss_blocks[ip] = self.clock() + MISS_BLOCK_SECONDS
            self.engine.clear(item, "miss", ip)

    def should_alert_global(self) -> bool:
        """At most one audit alert per hour for the global OTP limit."""
        with self._lock:
            now = self.clock()
            if now - self._global_alerted_at >= 3600:
                self._global_alerted_at = now
                return True
            return False
