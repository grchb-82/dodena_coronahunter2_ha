"""Gemeinsame Rangliste für die DODENA-CoronaHunter-Karte."""

from typing import Any

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.storage import Store

try:
    from probatio import Required
except ImportError:  # Ältere HA-Versionen
    from voluptuous import Required

from .scores import Leaderboard

DOMAIN = "dodena_coronahunter"
CONFIG_SCHEMA = cv.empty_config_schema(DOMAIN)


async def async_setup(hass: HomeAssistant, config: dict) -> bool:
    """Die Tabelle einmal laden und beide Befehle in HA registrieren."""
    store = Store(hass, 1, DOMAIN + ".scores", private=True, atomic_writes=True)
    board = Leaderboard(store)
    await board.load()
    hass.data[DOMAIN] = board
    websocket_api.async_register_command(hass, subscribe)
    websocket_api.async_register_command(hass, submit)
    return True


@websocket_api.websocket_command({Required("type"): DOMAIN + "/subscribe"})
@callback
def subscribe(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Nur geöffnete Tabellen erhalten Aktualisierungen."""
    board = hass.data[DOMAIN]
    msg_id = msg["id"]

    @callback
    def send(rows: list[dict]) -> None:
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
    try:
        await hass.data[DOMAIN].submit(
            msg["run_id"], connection.user.name, msg["score"], msg["level"]
        )
    except ValueError:
        connection.send_error(msg["id"], "invalid_result", "Invalid game result")
    except (HomeAssistantError, OSError):
        connection.send_error(msg["id"], "storage_error", "Could not save result")
    else:
        connection.send_result(msg["id"])
