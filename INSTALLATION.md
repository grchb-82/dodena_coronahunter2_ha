# DODENA CoronaHunter 0.1.4 installieren

CoronaHunter ist eine Home-Assistant-Integration mit eigener Dashboard-Karte. Du richtest die Schlafenszeiten unter **Einstellungen → Geräte & Dienste** ein. Die Integration lädt die Karte automatisch.

## Vorbereitung beim Umstieg

- Entferne die alte CoronaHunter-Ressource unter **Einstellungen → Dashboards → Ressourcen** oder aus der bisherigen Ressourcenliste in YAML. Bei einer früheren HACS-Installation entferne den alten Dashboard-Eintrag für CoronaHunter.
- Entferne die alte Version aus `www` und schließe auf den Geräten offene Seiten mit der alten Karte. Entferne auch lokal gespeicherte HTML-Spielversionen auf den betroffenen Geräten. Alte Kopien laufen unabhängig von Home Assistant.
- Falls die vorherige Ranglisten-Integration eingerichtet war, entferne nur den Eintrag `dodena_coronahunter:` aus der `configuration.yaml`. Die vorhandene Rangliste in `.storage` wird wiederverwendet.

## Installation aus dem HA-ZIP

1. Entpacke das Installationsarchiv. Kopiere den vollständigen Ordner `custom_components/dodena_coronahunter` nach `/config/custom_components/dodena_coronahunter`. Die Datei `manifest.json` muss direkt darin liegen. Kopiere auch die Unterordner `frontend` und `translations`. Behalte andere Integrationen im Ordner `custom_components`.
2. Starte Home Assistant neu. Öffne **Einstellungen → Geräte & Dienste → Integration hinzufügen** und suche nach **DODENA CoronaHunter**.
3. Wähle das erste HA-Konto, für das eine Sperre gelten soll. Stelle für jeden Wochentag Beginn und Ende ein und speichere. Ohne Auswahl eines Kontos beginnt die Einrichtung ohne Einschränkungen.
4. Lade das Dashboard auf jedem Gerät vollständig neu. Füge bei Bedarf über **Dashboard bearbeiten → Karte hinzufügen → DODENA CoronaHunter** die Karte hinzu. Eine bereits vorhandene Karte mit dem Typ `custom:dodena-coronahunter-card` kann weiterverwendet werden.

Es ist kein zusätzlicher Ressourceneintrag erforderlich. Falls du die Karte per YAML platzierst, reicht dieser Eintrag im Dashboard.

```yaml
type: custom:dodena-coronahunter-card
```

## Alternative über HACS

Sobald die Version im [GitHub-Repository](https://github.com/grchb-82/dodena_coronahunter2_ha) veröffentlicht ist, kannst du das Repository in HACS als benutzerdefiniertes Repository der Kategorie **Integration** hinzufügen und herunterladen. Fahre anschließend mit Schritt 2 fort. Verwende pro Installation nur einen der beiden Wege.

## Weitere Konten und Wochenpläne

Öffne **Einstellungen → Geräte & Dienste → DODENA CoronaHunter → Konfigurieren**. Wähle das nächste Konto oder ein Konto mit bestehendem Plan (✓). Du kannst einen Plan bearbeiten oder vollständig entfernen. Änderungen werden an verbundene Karten übermittelt.

- Jeder aktive Tag legt den Beginn einer Sperre fest. Montag 20 Uhr bis 7 Uhr sperrt von Montagabend bis Dienstagmorgen. Dienstag zu deaktivieren verhindert eine neue Sperre am Dienstagabend.
- Die vorgeschlagenen Uhrzeiten sind 20 bis 7 Uhr. Du kannst sie vor dem Speichern pro Tag anpassen. Gleiche Uhrzeiten bedeuten eine Sperre von 24 Stunden ab diesem Beginn. Ein deaktivierter Tag beginnt keine Sperre.
- Die HA-Zeitzone ist maßgeblich. Eine laufende oder pausierte Partie endet bei Sperrbeginn ohne Eintrag in die Top 10. Bei Freigabe erscheint wieder das Titelbild.
- Jedes Kind benötigt ein eigenes, angemeldetes HA-Konto ohne Berechtigung zur Änderung der Integration. Für Konten ohne Wochenplan gilt keine Zeitbeschränkung. Ein gemeinsam genutztes Konto hat auf allen Geräten denselben Plan.

## Wenn die Karte gesperrt bleibt

Prüfe, ob die Integration geladen ist, welches Konto angemeldet ist und ob die Verbindung zu Home Assistant besteht. Fehlt die Freigabe, startet kein Spiel. Nach einem Verbindungsabbruch kann ein erneutes Laden der Seite erforderlich sein. Kontrolliere, dass unter DODENA die Version **0.1.4** angezeigt wird.

Die Sperre gilt für diese HA-Integration. Sie ersetzt keine Gerätesperre und erfasst weder alte Offline-Kopien noch unabhängig ausgeführte oder veränderte Versionen des Spiels.
