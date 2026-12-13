# DODENA CoronaHunter v0.1.4

## Home Assistant integration

Add **DODENA CoronaHunter** under **Settings → Devices & services → Add integration**. The integration registers the dashboard card automatically. Reload the dashboard and select **DODENA CoronaHunter** from the card picker.

## Individual weekly bedtimes

Choose a Home Assistant account during setup. Use **Configure** to add another account, change a schedule or remove it. Each weekday has its own switch, start time and end time. The suggested hours are 20:00 to 07:00. Accounts without a schedule can play at any time.

Schedules use the Home Assistant time zone. Monday 20:00 to 07:00 ends on Tuesday morning. Matching start and end times lock play for 24 hours. An inactive day starts no new lock.

Bedtime ends active and paused games. The title screen returns when play is allowed again. Home Assistant checks access before delivering game assets and accepting scores. Play requires a live connection and a valid permission from the integration.

## Installation and migration

1. Remove any previous CoronaHunter dashboard resource and the old standalone JavaScript file. Remove the old `dodena_coronahunter:` entry from `configuration.yaml` if present.
2. Install the repository through HACS as an **Integration** or copy the complete `custom_components/dodena_coronahunter` folder to `/config/custom_components/`.
3. Restart Home Assistant, add the integration and configure the intended accounts. Reload all devices. The dashboard card type is `custom:dodena-coronahunter-card`.

Use individual accounts without permission to edit the integration. Previously downloaded offline copies run independently and must be removed from devices where bedtime rules should apply.
