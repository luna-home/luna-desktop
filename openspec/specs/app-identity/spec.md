# app-identity Specification

## Purpose

Legt fest, unter welchem Namen und welcher Paketidentität die Desktop-App erscheint, wo sie ihre
Daten ablegt und wie sie Einstellungen aus einer früheren Identität (Tricorder) übernimmt.

## Requirements

### Requirement: Sichtbarer App-Name
Die App SHALL sich an jeder für den Benutzer sichtbaren Stelle „LUNA Desktop“ nennen, in de und
en gleich. Im Konsolen-Theme erscheint der Name in Versalien. Der Name „Tricorder“ SHALL an
keiner sichtbaren Stelle mehr erscheinen.

#### Scenario: Fenster und Rahmen
- **WHEN** die App ihr Hauptfenster zeigt
- **THEN** lautet der Fenstertitel „LUNA Desktop“ und der Rahmen zeigt „LUNA DESKTOP“ (Konsole) bzw. „LUNA Desktop“ (Portal)

#### Scenario: Tray
- **WHEN** der Benutzer das Tray-Symbol ansieht oder sein Menü öffnet
- **THEN** nennen Tooltip und Menü die App „LUNA Desktop“

#### Scenario: Fehlerdialog beim Start
- **WHEN** die App wegen einer ungültigen Umgebungsvariable nicht startet
- **THEN** nennt der Fehlerdialog die App „LUNA Desktop“

#### Scenario: Seite nach dem Login-Redirect
- **WHEN** der Browser nach einer Anmeldung die Abschlussseite der App zeigt
- **THEN** trägt die Seite den Titel „LUNA Desktop“

### Requirement: Paketidentität
Die gebaute App SHALL die Kennung `de.kuckelsberg.luna.desktop` und den Produktnamen
„LUNA Desktop“ tragen. Installer-Dateien beginnen mit `LUNA-Desktop-`. Unter Linux heißen das
Programm und der Desktop-Eintrag `luna-desktop`.

#### Scenario: macOS-Build
- **WHEN** `pnpm build:mac` läuft
- **THEN** entsteht `release/<version>/LUNA-Desktop-<version>-arm64.dmg` mit der App „LUNA Desktop.app“

#### Scenario: Linux-Build
- **WHEN** das `.deb` installiert ist
- **THEN** startet `luna-desktop` die App und das Fenster gehört zum Desktop-Eintrag `luna-desktop.desktop`

#### Scenario: Neben einem alten Tricorder
- **WHEN** auf einem Rechner noch der Tricorder installiert ist und LUNA Desktop installiert wird
- **THEN** sind beide Apps getrennt installiert und keine überschreibt die andere

### Requirement: Eigener Datenordner
Ohne `TRICORDER_USER_DATA` und ohne `--user-data-dir` SHALL die gepackte App den Standardordner
für „LUNA Desktop“ nutzen und der Dev-Lauf den Ordner „LUNA Desktop Dev“. Die bestehenden
Vorrangregeln (env > Argument > Standard) bleiben unverändert.

#### Scenario: Gepackte App ohne Vorgabe
- **WHEN** die gepackte App ohne Variable und ohne Argument startet
- **THEN** liegen `settings.json`, `secrets.json` und `logs/` im Standardordner von „LUNA Desktop“

#### Scenario: Dev-Lauf
- **WHEN** `pnpm dev` ohne `TRICORDER_USER_DATA` startet
- **THEN** nutzt die App `<appData>/LUNA Desktop Dev`

#### Scenario: Variable gesetzt
- **WHEN** `TRICORDER_USER_DATA` auf einen absoluten Pfad gesetzt ist
- **THEN** nutzt die App genau diesen Ordner und übernimmt nichts aus einem alten Ordner

### Requirement: Einstellungen aus dem Tricorder übernehmen
Beim Start SHALL die App einmalig `settings.json` aus dem alten Tricorder-Ordner (gepackt bzw.
„Tricorder Dev“) in ihren Standardordner kopieren, wenn dort noch keine `settings.json` liegt und
die alte Datei existiert. Gespeicherte Logins (`secrets.json`) SHALL sie nicht übernehmen. Die
alte Datei bleibt unverändert.

#### Scenario: Erster Start nach dem Umstieg
- **GIVEN** im alten Tricorder-Ordner liegt eine `settings.json` mit Theme `portal` und Autostart an
- **WHEN** LUNA Desktop zum ersten Mal startet
- **THEN** zeigt die App das Theme Portal, der Autostart ist an und die alte Datei ist unverändert

#### Scenario: Schon übernommen
- **GIVEN** im neuen Ordner liegt bereits eine `settings.json`
- **WHEN** die App startet
- **THEN** liest sie nur die neue Datei und kopiert nichts

#### Scenario: Kein alter Ordner
- **WHEN** die App auf einem Rechner ohne Tricorder zum ersten Mal startet
- **THEN** startet sie mit den Standard-Einstellungen, ohne Fehler im Log

#### Scenario: Alte Datei kaputt
- **GIVEN** die alte `settings.json` ist kein gültiges JSON
- **WHEN** die App sie übernimmt
- **THEN** startet sie mit den Standard-Einstellungen und behandelt die kopierte Datei wie jede kaputte Einstellungsdatei

### Requirement: Linux-Autostart unter neuem Namen
Unter Linux SHALL die App ihren Autostart-Eintrag als `luna-desktop.desktop` schreiben. Beim
Übernehmen der Einstellungen SHALL sie eine alte `tricorder.desktop` im selben Autostart-Ordner
entfernen, sofern diese die alte App startet.

#### Scenario: Autostart nach Umstieg
- **GIVEN** `$XDG_CONFIG_HOME/autostart/tricorder.desktop` startet den alten Tricorder mit `--hidden`
- **WHEN** LUNA Desktop beim ersten Start mit Autostart an die Einstellungen übernimmt
- **THEN** gibt es `luna-desktop.desktop` und keine `tricorder.desktop` mehr
