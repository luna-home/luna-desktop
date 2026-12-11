# Plan: Recaps von Claude Code im logbuch speichern

Stand 2026-10-28. Wunsch von Patrick: Die Recaps, die Claude Code nach einer Pause zeigt
(„recap: Wir bauen M1, das Segelschiff, … (disable recaps in /config)“), sollen genau so im
logbuch landen.

Umgesetzt am 2026-10-28; Import in die echte DB lief (94 Recaps aus 175 Transkripten,
Sicherung davor: `~/.logbuch/logbuch.db.vor-recaps`).

Entschieden:

- Eigene Tabelle `recaps`; `entries` und ihre Semantik bleiben unverändert.
- Eingelesen wird im Hook `UserPromptSubmit` (wenn Patrick zurückkommt und tippt) und in
  `SessionEnd` (der Rest). Dazu ein einmaliger Import der vorhandenen Recaps.
- Text wörtlich, nur der angehängte Zusatz ` (disable recaps in /config)` fällt weg.

## Befund

- Kein Hook meldet einen Recap. Claude Code schreibt ihn ins Session-Transkript
  (`~/.claude/projects/<projekt>/<session>.jsonl`) als eine Zeile:

  ```json
  {"type": "system", "subtype": "away_summary", "content": "Wir bauen M1, … (disable recaps in /config)",
   "timestamp": "2026-10-28T09:41:14.221Z", "uuid": "d6629025-…", "sessionId": "e9b77d23-…",
   "cwd": "/Users/pkuckelsberg/workspace/luna/games/sail-and-explore", "gitBranch": "m1-sailing-ship"}
  ```

- Heute liegen 86 Recaps in 42 Transkripten.
- Jeder Hook bekommt `transcript_path`. Ein 25-MB-Transkript zeilenweise mit Substring-Vorfilter
  zu durchsuchen dauert ~30 ms; einen Lese-Offset je Session braucht es also nicht.

## Umsetzung in `bin/logbuch` (Quelle der Wahrheit)

1. Schema ergänzen:

   ```sql
   CREATE TABLE IF NOT EXISTS recaps (
       uuid TEXT PRIMARY KEY,   -- uuid der Transkriptzeile; macht das Einlesen idempotent
       ts TEXT NOT NULL,        -- timestamp des Transkripts, in Ortszeit mit Offset (wie entries.ts)
       project TEXT NOT NULL,   -- current_project(cwd)
       session_id TEXT NOT NULL,
       branch TEXT,
       cwd TEXT,
       text TEXT NOT NULL
   );
   CREATE INDEX IF NOT EXISTS recaps_project ON recaps (project, ts);
   ```

2. `collect_recaps(transcript_path)`: Datei zeilenweise lesen, nur Zeilen mit `"away_summary"`
   parsen, `type == "system"` und `subtype == "away_summary"` prüfen, Zusatz per Regex
   `\s*\(disable recaps in /config\)\s*$` abschneiden, `INSERT OR IGNORE`. Kaputte Zeilen
   überspringen. Gibt die Zahl der neuen Recaps zurück.
3. Hooks:
   - neu `logbuch hook user-prompt-submit`: ruft `collect_recaps` auf und gibt **nichts** aus
     (stdout von `UserPromptSubmit` landet sonst als Kontext im Prompt).
   - `session-end`: ruft `collect_recaps` vor dem Summarizer auf, auch bei `reason == "resume"`.
   - Fehler landen wie bisher nur in `hooks.log`.
4. CLI:
   - `logbuch recaps [--projekt P] [-n N]`: die letzten Recaps (Standard: aktuelles Projekt, 5),
     mit Stempel wie bei den Einträgen.
   - `logbuch recaps --einlesen`: alle `~/.claude/projects/*/*.jsonl` durchgehen (einmaliger
     Import, beliebig oft wiederholbar). Ausgabe: Zahl der neuen Recaps.
5. Hook-Konfiguration: `UserPromptSubmit` in `hooks/settings.json` eintragen. In
   `~/.claude/settings.json` trage ich ihn erst nach deinem OK ein (dort fehlen heute auch
   `SessionStart` und `Stop` von logbuch; das lasse ich, wie es ist).

## Tricorder

- `src/services/logbuch/main/store.ts`: `SCHEMA` (Kopie von `bin/logbuch`) um die Tabelle
  ergänzen, damit eine von der App angelegte DB sie auch hat.
- Anzeige in der App ist **nicht** Teil dieses Schritts (eigener Plan, wenn gewünscht).

## Tests

- `tests/test_logbuch.py`: Recap aus einem Temp-Transkript wird gespeichert, Zusatz
  abgeschnitten, Text sonst byte-gleich; zweites Einlesen legt keine Dublette an; andere
  `system`-Zeilen und kaputte Zeilen werden ignoriert; `hook user-prompt-submit` gibt nichts aus;
  Hook im Summarizer-Kind bleibt inert; `recaps --einlesen` über ein Temp-`HOME`.
- `pnpm test` (Store-Tests mit erweitertem Schema), `pnpm type-check`.
- Echtlauf: `logbuch recaps --einlesen` gegen eine **Kopie** der echten DB, prüfen, dass der
  Recap von heute 09:41 exakt drin steht; danach mit deinem OK gegen die echte DB.

## Doku

- `CLAUDE.md`: Tabellen `entries`, `pins` und `recaps`.

## Offen

- Soll `logbuch wo` (und später die App) den letzten Recap des Projekts mit anzeigen?
