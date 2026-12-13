"""Kurz gültige Freigaben pro angemeldetem HA-Benutzer."""

from collections.abc import Mapping

from homeassistant.util import dt as dt_util

from .schedule import next_change, validate_week

REFRESH = 15
LIFETIME = 35


class PlayAccess:
    def __init__(self, loop):
        self._loop = loop
        self._profiles = None
        self._listeners = {}
        self._timer = None

    def configure(self, profiles) -> None:
        """Beim Entladen und bei unlesbaren Optionen geschlossen bleiben."""
        self._profiles = None
        if isinstance(profiles, Mapping):
            self._profiles = {}
            for user_id, week in profiles.items():
                try:
                    self._profiles[user_id] = validate_week(week)
                except ValueError:
                    self._profiles[user_id] = None
        self._refresh()

    def status(self, user_id, now=None) -> dict:
        if not user_id or self._profiles is None:
            return {"state": "unavailable"}
        if user_id not in self._profiles:
            return {"state": "allowed", "valid_ms": LIFETIME * 1000}
        week = self._profiles[user_id]
        if week is None:
            return {"state": "unavailable"}
        now = now or dt_util.now()
        blocked, change = next_change(week, now)
        duration = LIFETIME if change is None else min(LIFETIME, change - now.timestamp())
        milliseconds = max(0, int(duration * 1000))
        if blocked:
            return {"state": "bedtime", "valid_ms": milliseconds}
        return {"state": "allowed", "valid_ms": milliseconds}

    def allowed(self, user_id) -> bool:
        return self.status(user_id)["state"] == "allowed"

    def subscribe(self, user_id, send):
        self._listeners[send] = user_id
        self._refresh()

        def unsubscribe():
            self._listeners.pop(send, None)
            if not self._listeners:
                self._cancel_timer()

        return unsubscribe

    def _cancel_timer(self):
        if self._timer is not None:
            self._timer.cancel()
            self._timer = None

    def _refresh(self):
        self._cancel_timer()
        now = dt_util.now()
        delay = REFRESH
        states = {}
        for send, user_id in tuple(self._listeners.items()):
            if user_id not in states:
                states[user_id] = self.status(user_id, now)
            state = states[user_id]
            try:
                send(state)
            except (OSError, RuntimeError):
                self._listeners.pop(send, None)
                continue
            if "valid_ms" in state:
                delay = min(delay, state["valid_ms"] / 1000 + 0.002)
        if self._listeners and self._profiles is not None:
            self._timer = self._loop.call_later(delay, self._refresh)
