# Spec Delta

## Purpose

Der Avatar oben rechts zeigt, wer angemeldet ist, und bündelt in einem Kontextmenü die
persönlichen Einstellungen der App (Theme) und das Abmelden.

## ADDED Requirements

### Requirement: Avatar oben rechts
Im angemeldeten Zustand SHALL der Rahmen oben rechts einen Avatar zeigen, in Konsole und Portal.
Er trägt die Initialen des Benutzers (aus dem Namen, sonst aus dem Benutzernamen, höchstens zwei
Zeichen, Versalien) und als zugänglichen Namen den vollen Namen.

#### Scenario: Initialen
- **GIVEN** der angemeldete Benutzer heißt „Patrick Kuckelsberg“
- **WHEN** die App einen Rahmen zeigt
- **THEN** steht oben rechts ein Avatar mit „PK“

#### Scenario: Kein Name im Token
- **GIVEN** das Token enthält keinen Namen, nur den Benutzernamen „tester“
- **WHEN** die App einen Rahmen zeigt
- **THEN** zeigt der Avatar „T“

#### Scenario: Auch im Alarm
- **WHEN** ein Dienst Red oder Yellow Alert zeigt
- **THEN** bleibt der Avatar sichtbar und bedienbar

### Requirement: Kontextmenü
Ein Klick oder Enter/Leertaste auf den Avatar SHALL ein Menü öffnen mit: Name und E-Mail des
Benutzers (unübersetzt), der Theme-Wahl und ABMELDEN. Escape, ein Klick außerhalb oder ein
zweiter Klick auf den Avatar schließt es; danach liegt der Fokus wieder auf dem Avatar.

#### Scenario: Öffnen und schließen per Tastatur
- **WHEN** der Avatar den Fokus hat und der Benutzer Enter drückt, danach Escape
- **THEN** öffnet sich das Menü mit dem Fokus auf dem ersten Eintrag und schließt sich wieder mit dem Fokus auf dem Avatar

#### Scenario: Benutzerangaben
- **WHEN** das Menü offen ist
- **THEN** zeigt es Name und E-Mail aus der Anmeldung

### Requirement: Theme im Avatar-Menü
Das Menü SHALL die Theme-Wahl Konsole/Portal enthalten. Die gewählte Option ist markiert. Eine
Wahl wechselt das Aussehen sofort und wird in `settings.app.theme` gespeichert. Scheitert das
Speichern, zeigt das Menü den Fehler mit Ursache. START SHALL keine Theme-Wahl mehr enthalten.

#### Scenario: Theme wechseln
- **GIVEN** das Theme ist Konsole
- **WHEN** der Benutzer im Avatar-Menü Portal wählt
- **THEN** zeigt die App sofort den Portal-Look, und nach einem Neustart ist Portal weiterhin aktiv

#### Scenario: START ohne DESIGN
- **WHEN** der Benutzer START öffnet
- **THEN** gibt es dort keine Chip-Reihe DESIGN

#### Scenario: Speichern scheitert
- **WHEN** das Schreiben der Einstellung fehlschlägt
- **THEN** zeigt das Menü den übersetzten Fehler und die technische Meldung unübersetzt daneben

### Requirement: Abmelden im Avatar-Menü
Das Menü SHALL den Befehl ABMELDEN enthalten, der das Abmelden aus `app-auth` auslöst.

#### Scenario: Abmelden
- **WHEN** der Benutzer im Menü ABMELDEN wählt
- **THEN** schließt sich das Menü und der Anmeldebildschirm erscheint
