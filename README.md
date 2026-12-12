# DODENA CoronaHunter 0.1.2

CoronaHunter 2 als eigene Dashboard-Karte für Home Assistant. Die Portierung basiert auf dem Python-Spiel mit dem Entwicklungsstand v0.68 vom 7. September 2025. Sie übernimmt das Titelbild mit dem ursprünglichen Spielnamen, die Pixelgrafiken im Format 256 × 224, die Sounds und die Spielmechanik. Das Spiel läuft lokal im Frontend.

## Update auf v0.1.2

Ersetze bei manueller Installation die bisherige JavaScript-Datei durch die neue Datei aus `dist`. Ändere die **vorhandene** Ressourcen-URL auf `/local/dodena-coronahunter-card.js?v=0.1.2` und lade die Seite vollständig neu. Ist die Karte doppelt eingetragen, kann die zuerst geladene Fassung aktiv bleiben. Bei HACS verwende den von HACS verwalteten Eintrag und entferne bei Bedarf alte manuelle Einträge. Unter DODENA muss außerhalb des Vollbilds **v0.1.2** erscheinen.

## Manuell installieren

1. Kopiere `dist/dodena-coronahunter-card.js` nach `/config/www/dodena-coronahunter-card.js`. Lege den Ordner `www` bei Bedarf neben der `configuration.yaml` an. Wenn du ihn erstmals anlegst, starte Home Assistant einmal neu.
2. Öffne **Einstellungen → Dashboards → ⋮ → Ressourcen → Ressource hinzufügen**. Wähle **JavaScript-Modul** und trage `/local/dodena-coronahunter-card.js?v=0.1.2` ein.
3. Lade das Dashboard neu. Füge die Karte **DODENA CoronaHunter** hinzu oder nutze eine manuelle Karte mit dem folgenden YAML.

```yaml
type: custom:dodena-coronahunter-card
```

Die einzelne JavaScript-Datei enthält alle Medien. Inhalte unter `www` sind über die jeweilige URL ohne Anmeldung abrufbar. Kopiere nur die fertige Datei dorthin. Ein Python-Prozess, HA-Entitäten und externe Dienste sind zum Spielen nicht erforderlich.

Falls du die Ressourcen in YAML verwaltest, ergänze stattdessen den bestehenden `lovelace`-Abschnitt in `configuration.yaml`. Behalte vorhandene Ressourcen bei und registriere die Karte nur einmal.

```yaml
lovelace:
  resource_mode: yaml
  resources:
    - url: /local/dodena-coronahunter-card.js?v=0.1.2
      type: module
```

Lade anschließend die Ressourcen und die Seite neu. Wenn eine ältere Version angezeigt wird, prüfe die Versionsangabe in der Ressourcen-URL und den Browser-Cache.

## HACS

Das Paket ist für ein benutzerdefiniertes Dashboard-Repository vorbereitet. Verwende den Repositorynamen `dodena-coronahunter-card`. Die Dateien `hacs.json`, `README.md` und der Ordner `dist` gehören direkt in das Stammverzeichnis. Beschreibung und passende Topics wie `home-assistant`, `hacs` und `lovelace` ergänzen.

Nach Veröffentlichung auf GitHub die öffentliche Repository-URL in HACS als benutzerdefiniertes Repository vom Typ **Dashboard** hinzufügen, herunterladen und die geladene Ressource prüfen. Bei einem GitHub-Release mit Tag `v0.1.2` kann die gleichnamige JS-Datei aus `dist` zusätzlich als Release-Datei angehängt werden. Bei einem Wechsel von der manuellen Installation die manuell angelegte Ressource entfernen, damit die Karte genau einmal geladen wird.

Vor einer öffentlichen Veröffentlichung die Weitergaberechte an den übernommenen Medien prüfen. Die Herkunft der verwendeten Audiodateien steht in [MEDIEN.md](MEDIEN.md).

## Optionen

Alle fünf Schalter sind optional und standardmäßig aktiviert. Sie sind über YAML und bei Unterstützung von `getConfigForm` auch im Karteneditor verfügbar.

```yaml
type: custom:dodena-coronahunter-card
sound: true
highscore: true
fullscreen: true
autofire: true
gamepad: true
```

| Option | Wirkung |
| --- | --- |
| `sound` | Voreinstellung des Tons. Das Lautsprechersymbol schaltet ihn während der Sitzung um. |
| `highscore` | Speichert und zeigt den persönlichen Bestwert im Browser an. |
| `fullscreen` | Zeigt die Vollbildtaste. Wenn natives Vollbild fehlt, füllt ein Dialog nach Möglichkeit den sichtbaren Bereich aus. |
| `autofire` | Automatisches Feuer per Maus auf Geräten ohne erkannten Touchscreen. Mit `false` löst das Spielfeld auf keinem Gerät Schüsse aus. |
| `gamepad` | Fragt bei fokussierter Karte den ersten verbundenen Controller ab. |

## Spielen

Klicke auf **Spiel starten** oder tippe das Titelbild an. Wenn das Spielfeld den Fokus hat, startet auch die Leertaste. Die Tastatur steuert nur die fokussierte Karte. Beim Verlassen pausiert eine laufende Partie.

| Aktion | Tastatur | Touch und Maus | Gamepad mit Standardbelegung |
| --- | --- | --- | --- |
| Bewegen | WASD oder Pfeile | Auf dem Spielfeld ziehen | Linker Stick oder Steuerkreuz |
| Dauerfeuer | Leertaste halten | „Feuer“ halten. Auf reinen Mausgeräten mit `autofire` auch die Maustaste auf dem Spielfeld halten. | A |
| Schild umschalten | Strg links | Schild antippen | X |
| Boost | Alt links oder Umschalt halten | Boost halten | B |
| Pause | P oder Esc | Pausensymbol | Start |
| Weiterspielen | Eingabe oder Esc | Weiterspielen | A oder Start |
| Nach Spielende | Eingabe | Noch einmal | A oder Start |

Auf dem Handy oder Tablet steuerst du mit einem Finger. Erkennt die Karte einen Touchscreen, gilt die manuelle Feuersteuerung auch für eine angeschlossene Maus. Fehlen eindeutige Angaben zum Zeigegerät, bleibt das automatische Feuer aus. Tippe mit dem zweiten Finger auf **Feuer** oder halte die Taste für Dauerfeuer. Zum Einsammeln eines Power-ups lass die Feuertaste rechtzeitig los. Bereits abgefeuerte Schüsse fliegen weiter. Die Spielhilfe lässt sich über das Fragezeichen öffnen. Ton, Gamepad, Vibration und Vollbild hängen vom verwendeten Browser und der WebView ab.

**Spielablauf.** Du beginnst mit drei Herzen und 20 Energiepunkten. Ein entkommenes Virus kostet ein Zehntelherz, ein Eisenvirus zwei. Ein direkter Treffer kostet ein Herz und setzt die Munition zurück. Danach ist das Schiff drei Sekunden geschützt.

Nach 35 Sekunden erscheinen in einer normalen Welle keine neuen Viren mehr. Sobald alle verbliebenen Gegner verschwunden sind, gibt es 15 Punkte pro Levelnummer und vier Sekunden Pause. In jedem fünften Level erscheint ein Boss. Er erfasst die Position des Schiffs alle zwei Sekunden neu. Der erste Boss hat 500 Lebenspunkte. Jeder weitere wird um 25 Prozent stärker.

**Power-ups.** Sammle sie ein oder zerstöre sie mit zwei Treffern für 80 Punkte pro Levelnummer. Die sechs Typen bieten Einzel- und Doppelschuss, drei Munitionsstufen und 20 zusätzliche Energiepunkte. Wiederholte gleichartige Upgrades lassen sich kombinieren. Der Schild und der Boost verbrauchen dieselbe Energie.

**Anzeige.** Oben stehen von links nach rechts die Herzen, der Bestwert, das Level und der Punktestand. Darunter siehst du Energie, Schaden und beim Boss dessen Lebensbalken.

## Lokale Daten

Die Karte verwendet nur die Benutzer-ID aus `hass.user.id` zur Trennung der lokalen Rekorde. Sie löst keine HA-Aktionen aus. Die Rekorde bleiben je Browserprofil und HA-Adresse getrennt. Das Löschen der Websitedaten entfernt sie. Ist der Browserspeicher blockiert, gilt der Bestwert nur für die aktuelle Seitensitzung. Der Schalter `highscore: false` blendet den Wert aus und unterbindet weitere Speicherung. Eine gemeinsame Rangliste oder Push-Funktion ist nicht enthalten.

## Entwicklung

Bearbeite die ES-Module und das Stylesheet in `src`. Die PNG- und MP3-Dateien in `assets` sind die Eingaben für den Build. Das erzeugte Modul in `dist` ist direkt auslieferbar. Zum Bauen reicht Python 3.10 oder neuer.

```sh
python3 tools/build.py --offline CoronaHunter.html
```

Die optionale HTML-Datei enthält dieselbe Spielkarte und kann ohne HA in einem Browser geöffnet werden. Sie verwendet einen eigenen Gast-Bestwert. Die Datei wird für die Installation in Home Assistant nicht benötigt.

## Dokumentation

- [Home Assistant – eigene Karten](https://contributors.home-assistant.io/frontend/custom-ui/card/)
- [Home Assistant – Ressourcen registrieren](https://contributors.home-assistant.io/frontend/custom-ui/resources/)
- [HACS – Dashboard-Repository](https://www.hacs.xyz/docs/publish/plugin/)
- [HACS – Voraussetzungen](https://www.hacs.xyz/docs/publish/start/)
