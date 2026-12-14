"""DODENA CoronaHunter 2 mit benutzerbezogener Spielfreigabe."""

from dataclasses import dataclass
import json
from pathlib import Path
from typing import Any

from homeassistant.components import websocket_api
from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.storage import Store

try:
    from probatio import Optional, Required
except ImportError:  # Ältere HA-Versionen
    from voluptuous import Optional, Required

from .access import PlayAccess
from .const import DOMAIN, SCHEDULES, TITLE
from .dashboard import CARD, CARD_PATH, register_resource, remove_resource
from .scores import Leaderboard

CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)
FRONTEND = Path(__file__).parent / "frontend"


@dataclass
class Runtime:
    board: Leaderboard
    access: PlayAccess
    media: dict


def _load_media() -> dict:
    return json.loads((FRONTEND / "media.json").read_text(encoding="utf-8"))


async def async_setup(hass: HomeAssistant, config: dict) -> bool:
    """Nur das Kartenmodul öffentlich registrieren. Die Medien erfordern Freigabe."""
    store = Store(hass, 1, DOMAIN + ".scores", private=True, atomic_writes=True)
    board = Leaderboard(store)
    await board.load()
    media = await hass.async_add_executor_job(_load_media)
    hass.data[DOMAIN] = Runtime(board, PlayAccess(hass.loop), media)
    for handler in (watch_access, get_media, subscribe, submit):
        websocket_api.async_register_command(hass, handler)
    await hass.http.async_register_static_paths([
        StaticPathConfig(CARD_PATH, str(FRONTEND / CARD), False)
    ])
    return True


async def _apply_options(hass: HomeAssistant, entry: ConfigEntry) -> None:
    hass.data[DOMAIN].access.configure(entry.options.get(SCHEDULES))


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    await _apply_options(hass, entry)
    if entry.title == "DODENA CoronaHunter":
        hass.config_entries.async_update_entry(entry, title=TITLE)
    await register_resource(hass, entry)
    entry.async_on_unload(entry.add_update_listener(_apply_options))
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    hass.data[DOMAIN].access.configure(None)
    return True


async def async_remove_entry(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Nur beim Entfernen der Integration die eigene Ressource löschen."""
    await remove_resource(hass, entry)


@websocket_api.websocket_command({Required("type"): DOMAIN + "/access"})
@callback
def watch_access(hass, connection, msg):
    """Übertrage nur den Freigabestatus des angemeldeten Kontos."""
    msg_id = msg["id"]

    @callback
    def send(state):
        connection.send_event(msg_id, state)

    connection.send_result(msg_id)
    connection.subscriptions[msg_id] = hass.data[DOMAIN].access.subscribe(connection.user.id, send)


def _permitted(hass, connection, msg) -> bool:
    if hass.data[DOMAIN].access.allowed(connection.user.id):
        return True
    connection.send_error(msg["id"], "play_locked", "Game access is currently locked")
    return False


@websocket_api.websocket_command({Required("type"): DOMAIN + "/media"})
@callback
def get_media(hass, connection, msg):
    if _permitted(hass, connection, msg):
        connection.send_result(msg["id"], hass.data[DOMAIN].media)


@websocket_api.websocket_command({
    Required("type"): DOMAIN + "/subscribe",
    Optional("best_only"): bool,
})
@callback
def subscribe(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Je nach Ansicht nur die Höchstpunktzahl oder die gesamte Top 10 senden."""
    if not _permitted(hass, connection, msg):
        return
    board = hass.data[DOMAIN].board
    msg_id = msg["id"]
    best_only = msg.get("best_only", False)
    last_best = None

    @callback
    def send(rows: list[dict]) -> None:
        nonlocal last_best
        if not hass.data[DOMAIN].access.allowed(connection.user.id):
            return
        if best_only:
            best = rows[0]["score"] if rows else 0
            if best != last_best:
                connection.send_event(msg_id, best)
                last_best = best
            return
        connection.send_event(msg_id, rows)

    connection.subscriptions[msg_id] = board.subscribe(send)
    connection.send_result(msg_id)
    send(board.standings())


@websocket_api.websocket_command({
    Required("type"): DOMAIN + "/submit",
    Required("run_id"): str,
    Required("score"): int,
    Required("level"): int,
})
@websocket_api.async_response
async def submit(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Die angemeldete HA-Sitzung bestimmt den Namen."""
    if not _permitted(hass, connection, msg):
        return
    try:
        await hass.data[DOMAIN].board.submit(
            msg["run_id"], connection.user.name, msg["score"], msg["level"]
        )
    except ValueError:
        connection.send_error(msg["id"], "invalid_result", "Invalid game result")
    except (HomeAssistantError, OSError):
        connection.send_error(msg["id"], "storage_error", "Could not save result")
    else:
        connection.send_result(msg["id"])
