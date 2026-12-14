# DODENA CoronaHunter 2 v0.1.5

## Best score

The card now compares your personal best in this browser with first place in the shared Top 10. The higher score appears on the title screen, during play and after a game.

A new leader on another device updates the record threshold even while the table is closed. In that case Home Assistant sends just the top score. To earn a record, beat the higher score. Personal improvements are saved separately, and only the points you earned in a completed game go to the leaderboard.

## Dashboard and integration

- Find the integration and card under **DODENA CoronaHunter 2**. The new gaming icon appears in the integration and card header.
- Home Assistant-managed dashboards register the JavaScript module automatically and update an existing entry at the same path.
- The card restores its entry in the card picker when the frontend starts.

## Time restrictions

Under **Configure**, select an account. Leave **No time restrictions** off to set or edit bedtimes. Turning it on and confirming deletes that account’s weekly schedule and allows play at any time.

## Updating from 0.1.4

Update the complete integration, restart Home Assistant and reload the dashboard on each device. Leave any existing module entry in the dashboard resource manager in place. If you manage resources in YAML, set the module URL to `/dodena_coronahunter/dodena-coronahunter-card.js?v=0.1.5` before restarting.
