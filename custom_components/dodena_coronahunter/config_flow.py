"""Einrichtung und persönliche Wochenpläne über die HA-Oberfläche."""

try:
    import probatio as vol
except ImportError:
    import voluptuous as vol

from homeassistant import config_entries
from homeassistant.core import callback
from homeassistant.helpers import selector

from .const import DAYS, DOMAIN, SCHEDULES, TITLE
from .schedule import DEFAULT_END, DEFAULT_START, validate_week


def week_schema(existing):
    fields = {}
    for day in DAYS:
        enabled, start, end = (day + suffix for suffix in ("_enabled", "_start", "_end"))
        fields[vol.Required(enabled, default=existing.get(enabled, True))] = bool
        fields[vol.Required(start, default=existing.get(start, DEFAULT_START))] = selector.TimeSelector()
        fields[vol.Required(end, default=existing.get(end, DEFAULT_END))] = selector.TimeSelector()
    return vol.Schema(fields)


class ScheduleSteps:
    """Gemeinsame Schritte für die erste Einrichtung und spätere Änderungen."""

    async def choose(self, step, user_input):
        profiles = self.profiles()
        users = await self.hass.auth.async_get_users()
        names = {u.id: u.name or u.id[:8] for u in users if u.is_active and not u.system_generated}
        choices = []
        for uid, name in sorted(names.items(), key=lambda item: item[1].casefold()):
            label = name if list(names.values()).count(name) == 1 else f"{name} ({uid[:8]})"
            choices.append({"value": uid, "label": ("✓ " if uid in profiles else "") + label})
        errors = {}
        if user_input is not None:
            uid = user_input.get("user_id")
            if not uid and step == "user":
                return self.finish({})
            if uid not in names:
                errors["base"] = "unknown_user"
            elif user_input.get("remove") and uid in profiles:
                del profiles[uid]
                return self.finish(profiles)
            elif user_input.get("remove"):
                errors["base"] = "no_plan"
            else:
                self._uid = uid
                self._label = names[uid]
                return await self.async_step_schedule()
        field = vol.Optional if step == "user" else vol.Required
        fields = {field("user_id"): selector.SelectSelector(selector.SelectSelectorConfig(
            options=choices, mode=selector.SelectSelectorMode.DROPDOWN
        ))}
        if step == "init":
            fields[vol.Required("remove", default=False)] = bool
        return self.async_show_form(step_id=step, data_schema=vol.Schema(fields), errors=errors)

    async def async_step_schedule(self, user_input=None):
        profiles = self.profiles()
        errors = {}
        if user_input is not None:
            try:
                profiles[self._uid] = validate_week(user_input)
            except ValueError:
                errors["base"] = "invalid_time"
            else:
                return self.finish(profiles)
        return self.async_show_form(
            step_id="schedule", data_schema=week_schema(profiles.get(self._uid, {})),
            description_placeholders={"name": self._label}, errors=errors
        )


class CoronaHunterConfigFlow(ScheduleSteps, config_entries.ConfigFlow, domain=DOMAIN):
    VERSION = 1

    async def async_step_user(self, user_input=None):
        await self.async_set_unique_id(DOMAIN)
        self._abort_if_unique_id_configured()
        return await self.choose("user", user_input)

    def profiles(self):
        return {}

    def finish(self, profiles):
        return self.async_create_entry(title=TITLE, data={}, options={SCHEDULES: profiles})

    @staticmethod
    @callback
    def async_get_options_flow(config_entry):
        return CoronaHunterOptionsFlow()


class CoronaHunterOptionsFlow(ScheduleSteps, config_entries.OptionsFlow):
    async def async_step_init(self, user_input=None):
        return await self.choose("init", user_input)

    def profiles(self):
        return dict(self.config_entry.options.get(SCHEDULES, {}))

    def finish(self, profiles):
        return self.async_create_entry(title="", data={SCHEDULES: profiles})
