# DODENA CoronaHunter v0.1.0

Play CoronaHunter 2 directly on your Home Assistant dashboard. The card runs in your browser and includes the pixel art, music and sound effects in a single JavaScript file.

## Gameplay

- Stop waves of viruses before they escape through the left edge of the screen. Each escape costs a fraction of a heart.
- Face a boss every fifth level. The boss tracks your ship and gains more health with each encounter.
- Collect six types of power-ups or hit them twice for bonus points. Combine ammunition upgrades to increase damage or fire faster.
- Manage a shared energy reserve for your shield and speed boost.

## Controls and settings

Steer with the arrow keys or WASD and hold Space to fire. On a touchscreen, drag anywhere on the playfield to move and fire automatically. Mouse controls and compatible gamepads are also supported.

Use the card editor or YAML to configure sound, local high scores, the fullscreen button, automatic fire while dragging and gamepad support. Personal best scores are stored separately for each Home Assistant user in the current browser profile.

## Getting started

Copy `dist/dodena-coronahunter-card.js` to `/config/www/`. Register `/local/dodena-coronahunter-card.js?v=0.1.0` as a JavaScript module in your dashboard resources, then reload the dashboard. Add **DODENA CoronaHunter** from the card picker or use the following YAML.

```yaml
type: custom:dodena-coronahunter-card
```
