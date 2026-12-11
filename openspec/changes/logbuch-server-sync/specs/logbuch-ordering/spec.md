# Spec Delta

## Purpose

Legt fest, welcher Eintrag eines Themas als dessen aktueller Stand gilt und in welcher
Reihenfolge Verläufe erscheinen. CLI und App verhalten sich gleich, auch wenn Einträge von
mehreren Geräten in beliebiger Reihenfolge in einer DB ankommen.

## ADDED Requirements

### Requirement: Aktueller Stand nach Zeitpunkt
Der aktuelle Stand eines Themas SHALL der Eintrag mit dem spätesten Zeitpunkt `ts` sein, als
absoluter Zeitpunkt unter Beachtung des gespeicherten Offsets. Bei gleichem Zeitpunkt gewinnt der
später lokal gespeicherte Eintrag. Das gilt für `logbuch wo`, `logbuch zeig`, WO WAR ICH, die
Themenseite und die Frage, ob ein Thema abgeschlossen ist.

#### Scenario: Älterer Eintrag kommt später an
- **GIVEN** die DB enthält zu „Thema“ einen Eintrag von 11:00
- **WHEN** der Abgleich einen Eintrag desselben Themas von 10:00 eines anderen Geräts einfügt
- **THEN** bleibt der Eintrag von 11:00 der aktuelle Stand, in CLI und App

#### Scenario: Unterschiedliche Offsets
- **GIVEN** ein Eintrag mit `ts` `2026-10-25T02:30:00+02:00` und einer mit `2026-10-25T02:10:00+01:00`
- **WHEN** der aktuelle Stand bestimmt wird
- **THEN** gilt der zweite als neuer (01:10 UTC gegen 00:30 UTC)

#### Scenario: Abschluss von einem anderen Gerät
- **GIVEN** am Mac ist „Thema“ um 12:00 abgeschlossen, am PC gibt es einen Eintrag von 11:00
- **WHEN** beide abgeglichen haben
- **THEN** gilt „Thema“ auf beiden Geräten als abgeschlossen

### Requirement: Verlauf nach Zeitpunkt
Verläufe eines Themas und Listen über Themen SHALL nach demselben Zeitpunkt absteigend sortiert
sein (neueste zuerst), mit derselben Regel bei Gleichstand.

#### Scenario: Gemischter Verlauf
- **GIVEN** Einträge von Mac und PC sind abwechselnd und nicht in zeitlicher Reihenfolge angekommen
- **WHEN** der Benutzer die Themenseite oder `logbuch zeig` öffnet
- **THEN** stehen die Einträge streng nach Zeitpunkt, neueste zuerst
