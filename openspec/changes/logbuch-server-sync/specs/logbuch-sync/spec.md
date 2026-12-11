# Spec Delta

## Purpose

Die lokale logbuch-DB jedes Geräts wird mit einem Server je Benutzer abgeglichen. So sieht der
Benutzer auf jedem Rechner denselben Stand, während CLI, Hooks und App weiter lokal und ohne
Netz schreiben.

## ADDED Requirements

### Requirement: Lokal schreiben ohne Netz
CLI, Claude-Hooks und App SHALL weiterhin in die lokale DB schreiben, unabhängig von Netz,
Server und Anmeldung. Kein Schreibbefehl SHALL auf den Server warten.

#### Scenario: CLI ohne Netz
- **GIVEN** der Server ist nicht erreichbar
- **WHEN** `logbuch merk "Thema" "- Stand"` läuft
- **THEN** ist der Eintrag sofort lokal gespeichert und erscheint in der App unter WO WAR ICH

### Requirement: Abgleich in beide Richtungen
Ist der Benutzer angemeldet und ein Server konfiguriert, SHALL die App lokale Einträge, Recaps
und Pins zum Server bringen und die des Servers lokal übernehmen. Sie gleicht nach jeder lokalen
Änderung ab (höchstens wenige Sekunden später), nach der Anmeldung, beim Start und mindestens
einmal je Minute.

#### Scenario: Eintrag vom Mac erscheint am PC
- **GIVEN** Mac und PC sind mit demselben Benutzer angemeldet und online
- **WHEN** am Mac ein Eintrag zu „Thema“ entsteht
- **THEN** zeigt die App am PC spätestens nach zwei Minuten diesen Eintrag als aktuellen Stand von „Thema“

#### Scenario: Recaps
- **WHEN** ein Hook am PC neue Recaps einliest
- **THEN** stehen sie nach dem nächsten Abgleich auch in der Mac-DB

#### Scenario: Einträge ohne laufende App
- **GIVEN** LUNA Desktop läuft nicht
- **WHEN** Hooks und CLI Einträge schreiben und die App später startet
- **THEN** bringt der erste Abgleich nach dem Start diese Einträge zum Server

### Requirement: Keine Duplikate
Jeder Eintrag und jeder Recap SHALL eine geräteübergreifende Kennung tragen. Ein wiederholter
oder abgebrochener Abgleich SHALL weder lokal noch auf dem Server doppelte Einträge erzeugen.

#### Scenario: Abbruch mitten im Abgleich
- **WHEN** die Verbindung nach dem Hochladen, aber vor der Bestätigung abreißt und der Abgleich später wiederholt wird
- **THEN** existiert jeder Eintrag lokal und auf dem Server genau einmal

### Requirement: Vorhandene Daten beim ersten Abgleich
Beim ersten Abgleich eines Geräts SHALL die App alle vorhandenen lokalen Einträge und Recaps
hochladen und alle Einträge des Servers übernehmen. Alte DBs ohne Kennungen werden beim Öffnen
automatisch ergänzt, durch CLI und App gleichermaßen.

#### Scenario: Altes logbuch des Macs
- **GIVEN** die Mac-DB hat 800 Einträge aus der Zeit vor dem Abgleich
- **WHEN** der Mac zum ersten Mal abgleicht
- **THEN** liegen danach alle 800 Einträge auf dem Server, und ein PC sieht sie nach seinem Abgleich

#### Scenario: Migration durch das CLI
- **GIVEN** eine DB ohne die neuen Spalten
- **WHEN** zuerst das CLI (nicht die App) die DB öffnet
- **THEN** ergänzt es die Spalten und Kennungen, und die App liest die DB danach ohne Fehler

### Requirement: Angeheftete Themen geräteübergreifend
Die Menge der angehefteten Themen (Thema und Position) SHALL geräteübergreifend gleich sein.
Bei abweichenden Ständen gilt die zuletzt geänderte Menge vollständig. Höchstens vier Pins
bleiben die Regel.

#### Scenario: Anheften am PC
- **WHEN** am PC „Thema“ auf Position 2 angeheftet wird
- **THEN** ist es nach dem Abgleich auch am Mac auf Position 2 angeheftet

#### Scenario: Abschließen löst den Pin überall
- **WHEN** am Mac `logbuch fertig "Thema"` läuft
- **THEN** ist „Thema“ nach dem Abgleich auch am PC nicht mehr angeheftet

### Requirement: Bindung an den Benutzer
Nach dem ersten Abgleich SHALL die lokale DB dem angemeldeten Benutzer gehören. Ist ein anderer
Benutzer angemeldet, SHALL die App nicht abgleichen und auf den logbuch-Seiten „ABGLEICH
GESPERRT: DB GEHÖRT EINEM ANDEREN BENUTZER“ mit Abhilfe zeigen. Lokal bleibt alles nutzbar.

#### Scenario: Anderer Benutzer
- **GIVEN** die DB wurde mit Benutzer A abgeglichen
- **WHEN** Benutzer B sich an der App anmeldet
- **THEN** lädt die App nichts hoch und nichts herunter und zeigt den Hinweis

#### Scenario: Server trennt Benutzer
- **WHEN** Benutzer A und Benutzer B abgleichen
- **THEN** sieht keiner die Einträge des anderen

### Requirement: Abgleichstand sichtbar, Fehler kein Alarm
Die logbuch-Seiten SHALL den Abgleichstand zeigen: Zeit des letzten erfolgreichen Abgleichs,
Anzahl noch nicht abgeglichener Einträge und bei einem Fehler Ursache und technische Meldung.
Abgleichfehler SHALL den Dienststatus nicht ändern; das logbuch bleibt `online`.

#### Scenario: Server nicht erreichbar
- **GIVEN** angemeldet, Server konfiguriert, aber nicht erreichbar
- **WHEN** der Benutzer WO WAR ICH öffnet
- **THEN** zeigt die Seite die Einträge ohne Alarm und den Abgleichstand „AUSSTEHEND“ mit Anzahl und Ursache

#### Scenario: Wieder erreichbar
- **WHEN** der Server wieder antwortet
- **THEN** gleicht die App ohne Zutun ab und zeigt die neue Zeit des letzten Abgleichs

### Requirement: Abgleich ohne Server-Konfiguration
Ist weder `LOGBUCH_API_URL` noch die Dienst-Einstellung `serverUrl` gesetzt, SHALL das logbuch
rein lokal arbeiten wie bisher und den Abgleichstand „NICHT EINGERICHTET“ zeigen. Ein
ungültiger Wert in `LOGBUCH_API_URL` SHALL den Start der App abbrechen.

#### Scenario: Ohne Server
- **WHEN** kein Server konfiguriert ist
- **THEN** funktionieren alle logbuch-Seiten wie bisher und es gibt keine Netzanfragen

### Requirement: Fehlende DB auf neuem Rechner
Fehlt die lokale DB und ist der Abgleich aktiv (angemeldet, Server konfiguriert), SHALL der
Yellow Alert zusätzlich den Befehl NEU ANLEGEN zeigen. Er legt die DB am angezeigten Pfad an und
gleicht sie sofort ab. Ohne aktiven Abgleich legt die App die DB nie selbst an.

#### Scenario: PC ohne logbuch
- **GIVEN** am PC gibt es keine DB, der Benutzer ist angemeldet, ein Server ist konfiguriert
- **WHEN** der Benutzer im Yellow Alert NEU ANLEGEN wählt
- **THEN** existiert die DB und WO WAR ICH zeigt die Themen vom Server
