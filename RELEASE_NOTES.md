# DODENA CoronaHunter v0.1.3

## Multitouch controls

Keep **Feuer** pressed while tapping **Schild** or holding **Boost**. You can steer at the same time. Each finger controls its own action. A quick tap on **Boost** now registers even between frames.

## Shared top 10

Open **Top 10** on the title screen or after a game. The table shows each player’s Home Assistant display name, level and score. It ranks the ten highest-scoring completed games across devices connected to the same Home Assistant instance.

A player can hold multiple places. Earlier submissions win ties. Open tables update automatically when the ranking changes. If a submission fails, select **Top 10 · Erneut senden** before starting another game.

## Installation

1. Update the dashboard card to v0.1.3. For a manual installation, copy `dist/dodena-coronahunter-card.js` to `/config/www/` and update the existing JavaScript module URL to `/local/dodena-coronahunter-card.js?v=0.1.3`.
2. To enable the shared table, copy `custom_components/dodena_coronahunter/` into `/config/custom_components/dodena_coronahunter/`. This step also applies to HACS dashboard installations.
3. Add the following top-level entry to `configuration.yaml`, restart Home Assistant and reload the dashboard on each device.

```yaml
dodena_coronahunter:
```

With the integration enabled, signed-in users of this Home Assistant instance can see the names, levels and scores on the leaderboard. Set `highscore: false` on a card to disable its high scores and leaderboard submissions.
