# DODENA CoronaHunter 0.1.3

CoronaHunter 2 als eigene Dashboard-Karte für Home Assistant. Die Portierung basiert auf dem Python-Spiel mit dem Entwicklungsstand v0.68 vom 7. September 2025. Sie übernimmt das Titelbild mit dem ursprünglichen Spielnamen, die Pixelgrafiken im Format 256 × 224, die Sounds und die Spielmechanik. Das Spiel läuft lokal im Frontend.

## Update auf v0.1.3

Ersetze bei manueller Installation die bisherige JavaScript-Datei durch die neue Datei aus `dist`. Ändere die **vorhandene** Ressourcen-URL auf `/local/dodena-coronahunter-card.js?v=0.1.3` und lade die Seite vollständig neu. Ist die Karte doppelt eingetragen, kann die zuerst geladene Fassung aktiv bleiben. Bei HACS verwende den von HACS verwalteten Eintrag und entferne bei Bedarf alte manuelle Einträge. Unter DODENA muss außerhalb des Vollbilds **v0.1.3** erscheinen.

Für die gemeinsame **Top 10** installierst du zusätzlich die Integration wie im nächsten Abschnitt beschrieben. Für die Touchsteuerung genügt die aktualisierte Karte.

## Gemeinsame Top 10 einrichten

1. Kopiere den Ordner `custom_components/dodena_coronahunter` aus diesem Projekt nach `/config/custom_components/dodena_coronahunter`. In diesem Ordner müssen `__init__.py`, `scores.py` und `manifest.json` direkt liegen. Dieser Schritt gilt auch für eine über HACS geladene Dashboard-Karte.
2. Ergänze auf oberster Ebene der bestehenden `configuration.yaml` einmalig den folgenden Eintrag.

```yaml
dodena_coronahunter:
```

3. Starte Home Assistant neu. Lade das Dashboard auf jedem Gerät neu. Lass `highscore` in der Kartenkonfiguration aktiviert.
4. Öffne am Titelbild oder nach Spielende **Top 10**. Die Rangliste zeigt Platz, HA-Anzeigename, Level und Punkte. Auf kleinen Bildschirmen kannst du durch die Tabelle scrollen. Mit dem Kreuz oder Esc schließt du sie.

Die zehn punktbesten abgeschlossenen Partien dieser HA-Instanz zählen. Ein Spieler kann mehrere Plätze belegen. Bei gleicher Punktzahl steht die zuerst gespeicherte Partie weiter oben. Ein Neustart aus der Pause oder der Abbruch einer Runde erzeugt keinen Eintrag. Geöffnete Tabellen erhalten Änderungen automatisch.

Bei einem Übertragungsfehler kannst du die Partie vor dem nächsten Spiel mit **Top 10 · Erneut senden** nochmals übermitteln. Die Kennung der Partie verhindert einen doppelten Eintrag. Wenn die Karte beim Öffnen auf die fehlende Integration hinweist, prüfe den Ordner, den YAML-Eintrag und die HA-Protokolle nach dem Neustart.

## Manuell installieren

1. Kopiere `dist/dodena-coronahunter-card.js` nach `/config/www/dodena-coronahunter-card.js`. Lege den Ordner `www` bei Bedarf neben der `configuration.yaml` an. Wenn du ihn erstmals anlegst, starte Home Assistant einmal neu.
2. Öffne **Einstellungen → Dashboards → ⋮ → Ressourcen → Ressource hinzufügen**. Wähle **JavaScript-Modul** und trage `/local/dodena-coronahunter-card.js?v=0.1.3` ein.
3. Lade das Dashboard neu. Füge die Karte **DODENA CoronaHunter** hinzu oder nutze eine manuelle Karte mit dem folgenden YAML.

```yaml
type: custom:dodena-coronahunter-card
```

Die einzelne JavaScript-Datei enthält alle Medien. Inhalte unter `www` sind über die jeweilige URL ohne Anmeldung abrufbar. Kopiere nur die fertige Datei dorthin. Das Spiel läuft auch ohne die Ranglisten-Integration.

Falls du die Ressourcen in YAML verwaltest, ergänze stattdessen den bestehenden `lovelace`-Abschnitt in `configuration.yaml`. Behalte vorhandene Ressourcen bei und registriere die Karte nur einmal.

```yaml
lovelace:
  resource_mode: yaml
  resources:
    - url: /local/dodena-coronahunter-card.js?v=0.1.3
      type: module
```

Lade anschließend die Ressourcen und die Seite neu. Wenn eine ältere Version angezeigt wird, prüfe die Versionsangabe in der Ressourcen-URL und den Browser-Cache.

## HACS

Füge [grchb-82/dodena_coronahunter2_ha](https://github.com/grchb-82/dodena_coronahunter2_ha) in HACS als benutzerdefiniertes Repository vom Typ **Dashboard** hinzu. Lade die Karte herunter und verwende die von HACS verwaltete Ressource. Entferne bei einem Wechsel von der manuellen Installation den alten Ressourceneintrag, damit die Karte genau einmal geladen wird.

Der Dateiname `dodena-coronahunter-card.js` ist in `hacs.json` festgelegt. Für die gemeinsame Rangliste installierst du zusätzlich die [HA-Integration](#gemeinsame-top-10-einrichten).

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
| `highscore` | Aktiviert den persönlichen Bestwert im Browser sowie die gemeinsame Top 10 mit der HA-Integration. |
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

Auf dem Handy oder Tablet steuerst du mit einem Finger. Erkennt die Karte einen Touchscreen, gilt die manuelle Feuersteuerung auch für eine angeschlossene Maus. Fehlen eindeutige Angaben zum Zeigegerät, bleibt das automatische Feuer aus. Tippe mit einem zweiten Finger auf **Feuer** oder halte die Taste für Dauerfeuer. Während du feuerst, kannst du mit weiteren Fingern **Schild** antippen und **Boost** halten. Wenn du einen Finger loslässt, bleiben die übrigen Berührungen aktiv. Zum Einsammeln eines Power-ups lass die Feuertaste rechtzeitig los. Bereits abgefeuerte Schüsse fliegen weiter. Die Spielhilfe lässt sich über das Fragezeichen öffnen. Ton, Gamepad, Vibration und Vollbild hängen vom verwendeten Browser und der WebView ab.

**Spielablauf.** Du beginnst mit drei Herzen und 20 Energiepunkten. Ein entkommenes Virus kostet ein Zehntelherz, ein Eisenvirus zwei. Ein direkter Treffer kostet ein Herz und setzt die Munition zurück. Danach ist das Schiff drei Sekunden geschützt.

Nach 35 Sekunden erscheinen in einer normalen Welle keine neuen Viren mehr. Sobald alle verbliebenen Gegner verschwunden sind, gibt es 15 Punkte pro Levelnummer und vier Sekunden Pause. In jedem fünften Level erscheint ein Boss. Er erfasst die Position des Schiffs alle zwei Sekunden neu. Der erste Boss hat 500 Lebenspunkte. Jeder weitere wird um 25 Prozent stärker.

**Power-ups.** Sammle sie ein oder zerstöre sie mit zwei Treffern für 80 Punkte pro Levelnummer. Die sechs Typen bieten Einzel- und Doppelschuss, drei Munitionsstufen und 20 zusätzliche Energiepunkte. Wiederholte gleichartige Upgrades lassen sich kombinieren. Der Schild und der Boost verbrauchen dieselbe Energie.

**Anzeige.** Oben stehen von links nach rechts die Herzen, der Bestwert, das Level und der Punktestand. Darunter siehst du Energie, Schaden und beim Boss dessen Lebensbalken.

## Speicherung und Sichtbarkeit

Der persönliche Bestwert wird pro HA-Benutzer-ID und Browserprofil gespeichert. Ist der Browserspeicher blockiert, gilt er nur in der aktuellen Seitensitzung. Bereits vorhandene lokale Bestwerte enthalten keine vollständigen Partiedaten und werden nicht in die Top 10 übernommen.

Die Integration speichert bis zu zehn Einträge über den HA-Speicher in `.storage/dodena_coronahunter.scores`. Die Karte sendet nach Spielende Punktzahl, Level und eine zufällige Partiekennung über die bestehende HA-Verbindung. Home Assistant ermittelt den Anzeigenamen aus der angemeldeten Sitzung. Fehlt der Name, erscheint „Spieler“. Alle angemeldeten Benutzer dieser Instanz können die Rangliste abrufen und Ergebnisse einreichen. Die Punkte entstehen im Browser. Der Server prüft das Datenformat, kann den Spielverlauf aber nicht verifizieren.

Mit `highscore: false` deaktivierst du auf dieser Karte den persönlichen Bestwert, den Zugriff auf die Tabelle und das Senden neuer Ergebnisse. Vorhandene Einträge bleiben gespeichert.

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
