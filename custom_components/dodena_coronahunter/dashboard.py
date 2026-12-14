"""Kartenmodul in den Dashboard-Ressourcen von Home Assistant verwalten."""

import logging

from homeassistant.components import frontend
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError

from .const import DOMAIN, VERSION

try:
    from homeassistant.components.lovelace.resources import ResourceStorageCollection
except ImportError:
    ResourceStorageCollection = None

_LOGGER = logging.getLogger(__name__)
CARD = "dodena-coronahunter-card.js"
CARD_PATH = f"/{DOMAIN}/{CARD}"
CARD_URL = f"{CARD_PATH}?v={VERSION}"
RESOURCE_ID = "card_resource_id"


async def _storage(hass: HomeAssistant):
    """Nur vollständig geladene, über die Oberfläche verwaltete Ressourcen nutzen."""
    lovelace = hass.data.get("lovelace")
    if isinstance(lovelace, dict):
        resources = lovelace.get("resources")
    else:
        resources = getattr(lovelace, "resources", None)
    if ResourceStorageCollection is None or not isinstance(resources, ResourceStorageCollection):
        return None

    # Vor dem ersten Dashboard-Aufruf kann die Liste noch ungeladen sein.
    await resources.async_get_info()
    if not getattr(resources, "loaded", True):
        raise HomeAssistantError("Dashboard resources have not finished loading")
    return resources


def _is_card(item: dict) -> bool:
    return item["url"].partition("?")[0] == CARD_PATH


async def register_resource(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Einen manuellen Eintrag aktualisieren oder ein eigenes Modul anlegen."""
    try:
        resources = await _storage(hass)
        if resources is not None:
            data = {"url": CARD_URL, "res_type": "module"}
            for item in resources.async_items():
                if _is_card(item):
                    if item["url"] != CARD_URL or item["type"] != "module":
                        await resources.async_update_item(item["id"], data)
                    return

            created = await resources.async_create_item(data)
            hass.config_entries.async_update_entry(
                entry, data={**entry.data, RESOURCE_ID: created["id"]}
            )
            return
    except (HomeAssistantError, OSError, ValueError, KeyError, AttributeError, TypeError) as err:
        _LOGGER.warning("Cannot register the CoronaHunter dashboard resource: %s", err)

    # Bei YAML oder nicht verfügbarer Ressourcenverwaltung das Frontend verwenden.
    frontend.add_extra_js_url(hass, CARD_URL)


async def remove_resource(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Manuell angelegte oder inzwischen umgewidmete Einträge behalten."""
    owned_id = entry.data.get(RESOURCE_ID)
    if not owned_id:
        return
    try:
        resources = await _storage(hass)
        if resources is None:
            return
        for item in resources.async_items():
            if item["id"] == owned_id and _is_card(item):
                await resources.async_delete_item(owned_id)
                return
    except (HomeAssistantError, OSError, ValueError, KeyError, AttributeError, TypeError) as err:
        _LOGGER.warning("Cannot remove the CoronaHunter dashboard resource: %s", err)
