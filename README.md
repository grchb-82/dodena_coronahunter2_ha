# DODENA CoronaHunter 2 v0.1.5

CoronaHunter 2 als Integration mit eigener Dashboard-Karte für Home Assistant. Die Portierung basiert auf dem Python-Spiel mit dem Entwicklungsstand v0.68 vom 7. September 2025. Sie übernimmt das Titelbild mit dem ursprünglichen Spielnamen, die Pixelgrafiken im Format 256 × 224, die Sounds und die Spielmechanik. Das Spiel läuft lokal im Frontend.

Du richtest die Schlafenszeiten unter **Einstellungen → Geräte & Dienste** ein. Wenn Home Assistant die Dashboard-Ressourcen verwaltet, registriert die Integration das Kartenmodul automatisch.

## Bestwert und Top 10

Als **Bestwert** zeigt die Karte den höheren Wert aus dem persönlichen Browserrekord und Platz 1 der gemeinsamen Top 10 an. Eine neue Spitzenpunktzahl auf einem anderen Gerät aktualisiert auch die laufende Partie. Du musst die Tabelle dafür nicht öffnen.

Für eine Rekordmeldung musst du den angezeigten Wert übertreffen. Eine persönliche Verbesserung unterhalb von Platz 1 speichert die Karte lokal. Die Punkte anderer Spieler werden deinem Konto nicht gutgeschrieben. Steht die Rangliste vorübergehend nicht zur Verfügung, kann die Karte den persönlichen Bestwert nutzen.

## Update von 0.1.4

Kopiere den kompletten Ordner `custom_components/dodena_coronahunter` aus dem HA-Paket nach `/config/custom_components/dodena_coronahunter` und ersetze die bisherigen Dateien. Nach der Veröffentlichung kannst du alternativ den Marketplace verwenden. Starte Home Assistant neu und lade das Dashboard auf jedem Gerät vollständig neu. Du musst die Integration und die Karte dafür nicht neu einrichten.

Hast du das Modul bereits unter **Einstellungen → Dashboards → ⋮ → Ressourcen** eingetragen, lass diesen Eintrag stehen. Beim Start aktualisiert die Integration den Eintrag am Pfad `/dodena_coronahunter/dodena-coronahunter-card.js` auf `?v=0.1.5`. Fehlt er, legt sie ihn an. Beim Entfernen der Integration löscht sie nur ihren selbst angelegten Eintrag. Der neue Standardname lautet **DODENA CoronaHunter 2**. Eigene Anzeigenamen haben Vorrang.

Bei Ressourcenverwaltung per YAML nutzt die Integration den Ladeweg über das Frontend. Wenn du das Modul explizit in YAML verwaltest, aktualisiere den vorhandenen Eintrag unter `lovelace.resources` vor dem Neustart. Falls die Karte im YAML-Modus fehlt, ergänze dort den folgenden Eintrag einmalig.

```yaml
- url: /dodena_coronahunter/dodena-coronahunter-card.js?v=0.1.5
  type: module
```

## Umstieg von einer älteren Einzelkarte

- Entferne die alte CoronaHunter-Ressource unter **Einstellungen → Dashboards → Ressourcen** oder aus der bisherigen Ressourcenliste in YAML. Bei einer früheren HACS-Installation entferne den alten Dashboard-Eintrag für CoronaHunter.
- Entferne die alte Version aus `www` und schließe auf den Geräten offene Seiten mit der alten Karte. Entferne auch lokal gespeicherte HTML-Spielversionen auf den betroffenen Geräten. Alte Kopien laufen unabhängig von Home Assistant.
- Falls die vorherige Ranglisten-Integration eingerichtet war, entferne nur den Eintrag `dodena_coronahunter:` aus der `configuration.yaml`. Die vorhandene Rangliste in `.storage` wird wiederverwendet.

## Installation aus dem HA-ZIP

1. Entpacke das HA-Installationsarchiv oder öffne das vollständige Projekt. Kopiere den vollständigen Ordner `custom_components/dodena_coronahunter` nach `/config/custom_components/dodena_coronahunter`. Die Datei `manifest.json` muss direkt darin liegen. Kopiere auch die Unterordner `brand`, `frontend` und `translations`. Behalte andere Integrationen im Ordner `custom_components`.
2. Starte Home Assistant neu. Öffne **Einstellungen → Geräte & Dienste → Integration hinzufügen** und suche nach **DODENA CoronaHunter 2**.
3. Wähle das erste HA-Konto, für das eine Sperre gelten soll. Stelle für jeden Wochentag Beginn und Ende ein und speichere. Ohne Auswahl eines Kontos beginnt die Einrichtung ohne Einschränkungen.
4. Lade das Dashboard auf jedem Gerät vollständig neu. Öffne **Dashboard bearbeiten → Karte hinzufügen** und suche im Reiter **Nach Karte** nach **DODENA CoronaHunter 2**. Die Auswahl zeigt einen Texteintrag. Die Spieloberfläche öffnet sich erst nach der Auswahl. Eine bereits vorhandene Karte mit dem Typ `custom:dodena-coronahunter-card` kann weiterverwendet werden.

## Wenn die Karte in der Auswahl fehlt

Öffne **Karte hinzufügen → Manuell** und verwende im Dashboard diesen Eintrag.

```yaml
type: custom:dodena-coronahunter-card
```

Falls „Custom element doesn't exist“ erscheint, kontrolliere unter **Einstellungen → Geräte & Dienste**, ob die Integration geladen ist. Öffne auf derselben HA-Adresse den Pfad `/dodena_coronahunter/dodena-coronahunter-card.js?v=0.1.5`. Der Pfad muss JavaScript liefern. Bei einem Fehler 404 prüfe die Installation und die HA-Protokolle.

Wenn die Datei erreichbar ist, prüfe unter **Einstellungen → Dashboards → ⋮ → Ressourcen**, ob der Pfad einmal als **JavaScript-Modul** vorhanden ist. Ergänze einen fehlenden Eintrag oder korrigiere den vorhandenen. Lade danach die Seite vollständig neu.

## Alternative über den Home Assistant Marketplace

Nach Veröffentlichung kannst du das öffentliche [GitHub-Repository](https://github.com/grchb-82/dodena_coronahunter2_ha) über **Einstellungen → Marketplace → Über Link hinzufügen** installieren. Wähle bei einer Rückfrage den Typ **Integration**. Verbinde bei Aufforderung dein GitHub-Konto. Folge nach der Installation dem Einrichtungsdialog und lade das Dashboard neu.

## Weitere Konten und Wochenpläne

Öffne **Einstellungen → Geräte & Dienste → DODENA CoronaHunter 2 → Konfigurieren**. Wähle das gewünschte Konto. Ein ✓ markiert einen gespeicherten Plan.

- Lasse **Keine Zeitbeschränkungen** ausgeschaltet, um den Wochenplan im nächsten Schritt einzurichten oder zu ändern.
- Schaltest du **Keine Zeitbeschränkungen** ein und bestätigst, löschst du den Wochenplan dieses Kontos. Das Konto darf jederzeit spielen. Um später wieder Zeitgrenzen zu setzen, musst du den Plan neu anlegen.

Änderungen werden an verbundene Karten übermittelt.

- Jeder aktive Tag legt den Beginn einer Sperre fest. Montag 20 Uhr bis 7 Uhr sperrt von Montagabend bis Dienstagmorgen. Dienstag zu deaktivieren verhindert eine neue Sperre am Dienstagabend.
- Die vorgeschlagenen Uhrzeiten sind 20 bis 7 Uhr. Du kannst sie vor dem Speichern pro Tag anpassen. Gleiche Uhrzeiten bedeuten eine Sperre von 24 Stunden ab diesem Beginn. Ein deaktivierter Tag beginnt keine Sperre.
- Die HA-Zeitzone ist maßgeblich. Eine laufende oder pausierte Partie endet bei Sperrbeginn ohne Eintrag in die Top 10. Bei Freigabe erscheint wieder das Titelbild.
- Jedes Kind benötigt ein eigenes, angemeldetes HA-Konto ohne Berechtigung zur Änderung der Integration. Für Konten ohne Wochenplan gilt keine Zeitbeschränkung. Ein gemeinsam genutztes Konto hat auf allen Geräten denselben Plan.

## Wenn die Karte gesperrt bleibt

Prüfe, ob die Integration geladen ist, welches Konto angemeldet ist und ob die Verbindung zu Home Assistant besteht. Fehlt die Freigabe, startet kein Spiel. Nach einem Verbindungsabbruch kann ein erneutes Laden der Seite erforderlich sein. Kontrolliere, dass unter DODENA die Version **0.1.5** angezeigt wird.

Die Sperre gilt für diese HA-Integration. Sie ersetzt keine Gerätesperre und erfasst weder alte Offline-Kopien noch unabhängig ausgeführte oder veränderte Versionen des Spiels.

## Gemeinsame Top 10

Öffne **Top 10** am Titelbild oder nach Spielende. Die Tabelle zeigt HA-Anzeigename, Level und Punkte.

Die zehn punktbesten abgeschlossenen Partien dieser HA-Instanz zählen. Ein Spieler kann mehrere Plätze belegen. Bei gleicher Punktzahl steht die zuerst gespeicherte Partie weiter oben. Ein Neustart aus der Pause oder der Abbruch einer Runde erzeugt keinen Eintrag. Bei geschlossener Tabelle überträgt Home Assistant für den Abgleich nur die höchste Punktzahl. Die geöffnete Top 10 erhält die Platzierungen mit Namen, Level und Punkten.

Bei einem Übertragungsfehler kannst du die Partie vor dem nächsten Spiel mit **Top 10 · Erneut senden** nochmals übermitteln. Die Kennung der Partie verhindert einen doppelten Eintrag.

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
| `highscore` | Aktiviert den Bestwert aus Browser und gemeinsamer Top 10 sowie die Rangliste und die Ergebnisübermittlung. |
| `fullscreen` | Zeigt die Vollbildtaste. Wenn natives Vollbild fehlt, füllt ein Dialog nach Möglichkeit den sichtbaren Bereich aus. |
| `autofire` | Automatisches Feuer per Maus auf Geräten ohne erkannten Touchscreen. Mit `false` löst das Spielfeld auf keinem Gerät Schüsse aus. |
| `gamepad` | Fragt bei fokussierter Karte den ersten verbundenen Controller ab. |

## Spielen

Klicke auf **Spiel starten** oder tippe das Titelbild an. Wenn das Spielfeld den Fokus hat, startet auch die Leertaste. Die Tastatur steuert nur die fokussierte Karte. Bei Fokusverlust pausiert das Spiel. Ein Wechsel des HA-Kontos, eine Sperre oder das Entfernen der Karte beendet die laufende Partie.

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

Die Integration speichert bis zu zehn Einträge über den HA-Speicher in `.storage/dodena_coronahunter.scores`. Die Karte sendet nach Spielende Punktzahl, Level und eine zufällige Partiekennung über die bestehende HA-Verbindung. Home Assistant ermittelt den Anzeigenamen aus der angemeldeten Sitzung. Fehlt der Name, erscheint „Spieler“. Angemeldete Benutzer mit aktueller Spielfreigabe können die Rangliste abrufen und Ergebnisse einreichen. Die Punkte entstehen im Browser. Der Server prüft das Datenformat, kann den Spielverlauf aber nicht verifizieren.

Mit `highscore: false` deaktivierst du auf dieser Karte den persönlichen Bestwert, den Zugriff auf die Tabelle und das Senden neuer Ergebnisse. Vorhandene Einträge bleiben gespeichert.

## Entwicklung

Bearbeite die ES-Module und das Stylesheet in `src`. Die PNG- und MP3-Dateien in `assets` und das Integrationsicon `custom_components/dodena_coronahunter/brand/icon.png` sind die Eingaben für den Build mit Python 3.10 oder neuer.

```sh
python3 tools/build.py
```

Der Build erzeugt das Kartenmodul und das Medienpaket unter `custom_components/dodena_coronahunter/frontend`. Die Kopie des Kartenmoduls unter `dist` enthält nur den Code und kleine Symbole der Oberfläche. Die Integration stellt den vollständigen Mediensatz über die angemeldete HA-Sitzung nach Prüfung der Spielzeit bereit. Das Spiel benötigt eine aktuelle Freigabe. Die Karte erhält nur den aktuellen Status des eigenen Kontos. Die Wochenpläne verbleiben in den Optionen der Integration.

## Dokumentation

- [Home Assistant – Einrichtungsdialog](https://contributors.home-assistant.io/core/integrations/config-flow/)
- [Home Assistant – Optionen](https://contributors.home-assistant.io/core/integrations/options-flow/)
- [Home Assistant – Marketplace](https://www.home-assistant.io/integrations/marketplace/)
