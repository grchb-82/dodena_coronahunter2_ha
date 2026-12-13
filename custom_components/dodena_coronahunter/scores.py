"""Die zehn besten abgeschlossenen Partien einer HA-Instanz."""

import asyncio
from collections.abc import Callable
import re
import unicodedata

LIMIT = 10
RUN_ID = re.compile(r"[0-9a-f]{32}")


def player_name(value: str | None) -> str:
    """Nur sichtbaren Text und höchstens 64 Zeichen übernehmen."""
    if not isinstance(value, str):
        return "Spieler"
    text = " ".join(value.split())
    clean = "".join(c for c in text if unicodedata.category(c) not in {"Cc", "Cf", "Cs"})
    return clean[:64].strip() or "Spieler"


def valid_game(run_id: str, score: int, level: int) -> bool:
    """Auch boolesche Werte und Fließkommazahlen ausschließen."""
    return (
        isinstance(run_id, str)
        and RUN_ID.fullmatch(run_id) is not None
        and type(score) is int and 0 <= score <= 999_999_999
        and type(level) is int and 1 <= level <= 9999
    )


def top_ten(entries: list[dict]) -> list[dict]:
    # Stabile Sortierung belässt bei Gleichstand die frühere Partie vorne.
    return sorted(entries, key=lambda row: row["score"], reverse=True)[:LIMIT]


class Leaderboard:
    def __init__(self, store):
        self._store = store
        self._lock = asyncio.Lock()
        self._entries: list[dict] = []
        self._listeners: set[Callable] = set()

    async def load(self) -> None:
        data = await self._store.async_load()
        if data is None:
            return
        if not isinstance(data, dict) or not isinstance(data.get("entries"), list):
            raise ValueError("Invalid CoronaHunter leaderboard")
        entries = []
        seen = set()
        for row in data["entries"]:
            if not isinstance(row, dict):
                continue
            run_id, score, level = row.get("run_id"), row.get("score"), row.get("level")
            if not valid_game(run_id, score, level) or run_id in seen:
                continue
            seen.add(run_id)
            entries.append({
                "run_id": run_id, "name": player_name(row.get("name")),
                "score": score, "level": level,
            })
        self._entries = top_ten(entries)

    def standings(self) -> list[dict]:
        return [
            {"name": row["name"], "score": row["score"], "level": row["level"]}
            for row in self._entries
        ]

    def subscribe(self, listener: Callable) -> Callable:
        self._listeners.add(listener)
        return lambda: self._listeners.discard(listener)

    async def submit(self, run_id: str, name: str, score: int, level: int) -> None:
        if not valid_game(run_id, score, level):
            raise ValueError("Invalid CoronaHunter result")
        async with self._lock:
            if any(row["run_id"] == run_id for row in self._entries):
                return
            entry = {"run_id": run_id, "name": player_name(name), "score": score, "level": level}
            ranked = top_ten([*self._entries, entry])
            if ranked == self._entries:
                return
            # Erst nach erfolgreichem Speichern an alle offenen Tabellen verteilen.
            await self._store.async_save({"entries": ranked})
            self._entries = ranked
            for listener in tuple(self._listeners):
                try:
                    listener(self.standings())
                except (OSError, RuntimeError):
                    # Ein getrenntes Gerät darf die übrigen Abos nicht unterbrechen.
                    self._listeners.discard(listener)
