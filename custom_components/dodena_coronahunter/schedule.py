"""Schlafenszeiten in der lokalen Zeitzone von Home Assistant."""

from collections.abc import Mapping
from datetime import datetime, time, timedelta
import re

from .const import DAYS

# Jeder Tag bezeichnet den Beginn seiner eigenen Sperre.
DEFAULT_START = "20:00:00"
DEFAULT_END = "07:00:00"
CLOCK = re.compile(r"(?:[01][0-9]|2[0-3]):[0-5][0-9](?::[0-5][0-9])?")


def parse_clock(value: str | time) -> time:
    if isinstance(value, time) and value.tzinfo is None and not value.microsecond:
        return value
    if not isinstance(value, str) or not CLOCK.fullmatch(value):
        raise ValueError("Invalid clock value")
    return time.fromisoformat(value)


def validate_week(week: Mapping) -> dict:
    """Nur die bekannten Felder mit eindeutigen Uhrzeiten speichern."""
    if not isinstance(week, Mapping):
        raise ValueError("Invalid week")
    clean = {}
    for day in DAYS:
        enabled = week.get(day + "_enabled")
        if type(enabled) is not bool:
            raise ValueError("Invalid day switch")
        clean[day + "_enabled"] = enabled
        for key in (day + "_start", day + "_end"):
            clean[key] = parse_clock(week.get(key)).isoformat()
    return clean


def boundary(day, clock: time, zone, *, end=False) -> float:
    """Bei der Zeitumstellung die erste Start- und letzte Endzeit verwenden."""
    local = datetime.combine(day, clock, tzinfo=zone).replace(fold=int(end))
    stamp = local.timestamp()
    if datetime.fromtimestamp(stamp, zone).time() == clock:
        return stamp
    # In der im Frühjahr übersprungenen Stunde gilt die nächste gültige Minute.
    local = local.replace(second=0, fold=0)
    for _ in range(180):
        local += timedelta(minutes=1)
        stamp = local.timestamp()
        if datetime.fromtimestamp(stamp, zone).time() == local.time():
            return stamp
    raise ValueError("Invalid local time")


def next_change(week: Mapping, now: datetime) -> tuple[bool, float | None]:
    """Aktuelle Sperre und nächste relevante Grenze als Unixzeit ermitteln."""
    today = now.date()
    current = now.timestamp()
    upcoming = []
    locked = False
    for offset in (-1, 0, 1):
        day = today + timedelta(days=offset)
        key = DAYS[day.weekday()]
        if not week[key + "_enabled"]:
            continue
        start = parse_clock(week[key + "_start"])
        end = parse_clock(week[key + "_end"])
        last = day + timedelta(days=int(end <= start))
        begin = boundary(day, start, now.tzinfo)
        finish = boundary(last, end, now.tzinfo, end=True)
        if begin <= current < finish:
            locked = True
            upcoming.append(finish)
        elif begin > current:
            upcoming.append(begin)
    return locked, min(upcoming, default=None)
