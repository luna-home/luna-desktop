# Spec Delta

## Purpose

Die Desktop-App hat genau eine Anmeldung bei Keycloak. Sie ist Pflicht, bleibt über Neustarts
erhalten und gibt allen Diensten dieselbe Identität und dasselbe Token.

## ADDED Requirements

### Requirement: Anmeldung ist Pflicht
Ohne gültige Anmeldung SHALL die App nur den Anmeldebildschirm zeigen: keine Rail, keine
Dienstseiten, keine Dienstdaten. Der Anmeldebildschirm hat den Befehl ANMELDEN. Das Tray-Menü
bleibt nutzbar (Öffnen, Beenden).

#### Scenario: Erster Start
- **GIVEN** auf diesem Rechner gab es noch keine Anmeldung
- **WHEN** die App startet
- **THEN** zeigt das Fenster den Anmeldebildschirm mit ANMELDEN und keine Rail

#### Scenario: Direkter Link auf eine Dienstseite
- **GIVEN** der Benutzer ist nicht angemeldet
- **WHEN** die App eine Dienstseite wie `#/logbuch` laden soll
- **THEN** erscheint der Anmeldebildschirm und nach der Anmeldung die angeforderte Seite

### Requirement: Anmelden im System-Browser
ANMELDEN SHALL die Keycloak-Anmeldung im System-Browser öffnen. Die App bekommt kein Passwort zu
sehen. Nach Erfolg zeigt der Browser eine Abschlussseite in der Sprache der App, und die App
wechselt ohne weiteren Klick in den angemeldeten Zustand.

#### Scenario: Erfolgreiche Anmeldung
- **WHEN** der Benutzer ANMELDEN wählt und sich im Browser anmeldet
- **THEN** zeigt die App START mit Rail und Avatar

#### Scenario: Anmeldung abgebrochen
- **WHEN** der Benutzer den Browser-Tab schließt oder die Anmeldung nach 5 Minuten nicht abgeschlossen ist
- **THEN** zeigt der Anmeldebildschirm „ANMELDUNG NICHT ABGESCHLOSSEN“ mit Ursache und ANMELDEN zum Wiederholen

### Requirement: Angemeldet bleiben
Ist OS-Verschlüsselung verfügbar, SHALL die App die Anmeldung über Neustarts behalten. Ohne
OS-Verschlüsselung SHALL sie bis zum Beenden gelten, und der Anmeldebildschirm SHALL das
erklären.

#### Scenario: Neustart
- **GIVEN** der Benutzer hat sich angemeldet, OS-Verschlüsselung ist verfügbar
- **WHEN** die App beendet und neu gestartet wird
- **THEN** zeigt sie START ohne Anmeldebildschirm

#### Scenario: Linux ohne Schlüsselbund
- **GIVEN** `safeStorage` meldet keine sichere Verschlüsselung
- **WHEN** der Benutzer sich anmeldet und die App neu startet
- **THEN** erscheint wieder der Anmeldebildschirm mit dem Hinweis, dass ein Schlüsselbund fehlt

### Requirement: Start ohne Netz
Mit einer gespeicherten Anmeldung SHALL die App auch ohne Verbindung zum Anmeldeserver starten
und angemeldet bleiben. Lokale Dienste arbeiten normal; Dienste mit Server melden ihren eigenen
Zustand (z. B. Red Alert bei notes).

#### Scenario: Offline-Start
- **GIVEN** eine gespeicherte Anmeldung, der Anmeldeserver ist nicht erreichbar
- **WHEN** die App startet
- **THEN** zeigt sie START, der Avatar trägt die Initialen des letzten Benutzers und ports und logbuch sind nutzbar

### Requirement: Abgelaufene Anmeldung
Lehnt der Anmeldeserver die gespeicherte Anmeldung ab (Sitzung beendet, abgelaufen, widerrufen),
SHALL die App die gespeicherte Anmeldung löschen und den Anmeldebildschirm mit dem Grund
„ANMELDUNG ABGELAUFEN“ zeigen.

#### Scenario: Sitzung am Server beendet
- **GIVEN** der Benutzer ist angemeldet
- **WHEN** die Sitzung in Keycloak beendet wird und die App das nächste Token anfordert
- **THEN** erscheint der Anmeldebildschirm mit „ANMELDUNG ABGELAUFEN“

### Requirement: Abmelden
ABMELDEN SHALL die Sitzung beim Anmeldeserver beenden (sofern erreichbar), die gespeicherte
Anmeldung löschen, alle zwischengespeicherten Dienstdaten im Fenster verwerfen und den
Anmeldebildschirm zeigen.

#### Scenario: Abmelden online
- **WHEN** der Benutzer im Avatar-Menü ABMELDEN wählt
- **THEN** zeigt die App den Anmeldebildschirm und nach einem Neustart ist der Benutzer weiterhin abgemeldet

#### Scenario: Abmelden offline
- **GIVEN** der Anmeldeserver ist nicht erreichbar
- **WHEN** der Benutzer ABMELDEN wählt
- **THEN** ist er lokal abgemeldet, und das Log vermerkt, dass die Server-Sitzung nicht beendet werden konnte

### Requirement: Anmeldeserver konfigurierbar
Die App SHALL den Anmeldeserver aus `LUNA_AUTH_ISSUER`, sonst aus der App-Einstellung
`authIssuer`, sonst aus dem beim Bauen gesetzten Standard nehmen. Ein ungültiger Wert in
`LUNA_AUTH_ISSUER` SHALL den Start wie jede ungültige Variable abbrechen. Ist kein Server
bekannt, zeigt der Anmeldebildschirm Yellow Alert mit Ursache und einem Feld für die Adresse.

#### Scenario: Variable gesetzt
- **WHEN** `LUNA_AUTH_ISSUER` eine gültige http(s)-Adresse ist
- **THEN** meldet sich die App bei diesem Server an, unabhängig von Einstellung und Standard

#### Scenario: Ungültige Variable
- **WHEN** `LUNA_AUTH_ISSUER` keine http(s)-Adresse ist
- **THEN** beendet sich die App mit einem Fehlerdialog, der die Variable nennt

#### Scenario: Kein Server bekannt
- **GIVEN** keine Variable, keine Einstellung, kein Standard
- **WHEN** die App startet
- **THEN** zeigt der Anmeldebildschirm Yellow Alert „ANMELDESERVER FEHLT“ und ein Feld für die Adresse

### Requirement: Dienste nutzen die App-Anmeldung
Dienste SHALL die Identität und ein gültiges Access-Token von der App bekommen und keine eigene
Anmeldung anbieten. Ändert sich die Anmeldung (an, ab, anderer Benutzer), SHALL jeder Dienst
davon erfahren.

#### Scenario: notes nach der Anmeldung
- **GIVEN** der Server von notes ist konfiguriert
- **WHEN** der Benutzer sich an der App anmeldet
- **THEN** zeigt notes die Tafel, ohne dass ein eigener Login nötig ist

#### Scenario: Token vom Dienst-Server abgelehnt
- **WHEN** ein Dienst-Server das Token auch nach einer Erneuerung ablehnt
- **THEN** zeigt der Dienst Yellow Alert mit Ursache, die App bleibt angemeldet

#### Scenario: Abmelden erreicht die Dienste
- **WHEN** der Benutzer sich abmeldet
- **THEN** verwirft notes seinen zwischengespeicherten Kartenstand
