# DODENA CoronaHunter v0.1.2

## Commit-Titel

```text
fix: Automatisches Feuern auf Touchgeräten verhindern
```

## Commit-Text

```text
Begrenze das automatische Feuern auf eindeutig erkannte Mausgeräte
ohne Touchscreen. Berücksichtige als Maus gemeldete Touchbewegungen
und verwerfe vorgemerkte Mausschüsse beim ersten Touchkontakt.

Zeige die passende Steuerung in der Spielhilfe an und erläutere
die Option für Maus-Autofeuer im Karteneditor.
```

## Commit title

```text
fix: prevent touch gestures reported as mouse input from firing
```

## Commit body

```text
Require a fine pointer with hover support and no indication of touch
input before enabling mouse autofire. Cancel pending mouse shots when
a touch contact arrives and preserve explicit fire button presses.

Show the active controls in the in-game help and clarify the mouse
autofire setting in the card editor.
```
