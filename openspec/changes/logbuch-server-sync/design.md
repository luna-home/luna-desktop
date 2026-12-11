# Design: logbuch auf dem Luna-Server, je Benutzer abgeglichen

## Context

- `bin/logbuch` (Python, Quelle der Wahrheit) legt das Schema an: `entries` (`id INTEGER
  PRIMARY KEY`, `ts` ISO mit Offset, Felder, `source`, `session_id`, `cwd`), `pins` (`project`,
  `topic`, `position` 1–4 UNIQUE, `ts`), `recaps` (`uuid` PK aus dem Transkript, idempotent per
  `INSERT OR IGNORE`). `src/services/logbuch/main/store.ts` spiegelt das Schema wörtlich und
  jede Abfrage; `cli-contract.spec.ts` prüft beide gegeneinander.
- Einträge werden nur angehängt: Es gibt kein Ändern und kein Löschen. `done` ist ein Eintrag;
  `fertig` und `loesen` löschen Pins.
- „Neuester Eintrag“ ist heute `ORDER BY id DESC` (z. B. `open_topics`, `resolve_topic`).
- Der Dienst beobachtet die DB-Datei (`fs.watch`, Fingerprint) und emittiert bei Änderungen;
  der Renderer lädt dann neu. Er legt die DB nie selbst an (`dbMissing` → Yellow Alert).
- Nach `app-login-avatar` gibt `ctx.auth.accessToken()` ein Token, dessen Audiences der Client
  `tricorder` per Mapper festlegt.

## Goals / Non-Goals

**Goals:**

- Jeder Schreibweg bleibt lokal und schnell; der Abgleich ist eine Zugabe der App.
- Ein einfaches, robustes Verfahren ohne Konfliktauflösung für Einträge (append-only).
- Ein Server, den später auch eine Android-App nutzen kann.

**Non-Goals:**

- Abgleich durch das CLI selbst (bewusst gewählt: kein Login im CLI).
- Ändern oder Löschen von Einträgen und damit Tombstones.
- Ende-zu-Ende-Verschlüsselung der Einträge (eigener Server, TLS, Owner-Trennung).
- Web-Oberfläche für das logbuch auf dem Server.

## Decisions

1. **Schema-Erweiterung (in `bin/logbuch`, gespiegelt in `store.ts`):**
   - `entries.uid TEXT` (UUIDv4, eindeutig per `CREATE UNIQUE INDEX entries_uid`),
     `entries.synced_at TEXT` (NULL = noch nicht auf dem Server).
   - `recaps.synced_at TEXT`; die vorhandene `uuid` ist schon geräteübergreifend.
   - `sync_state (key TEXT PRIMARY KEY, value TEXT)` mit `owner_sub`, `pull_cursor`,
     `pins_changed_at`.
   - Trigger `AFTER INSERT/DELETE ON pins` setzt `pins_changed_at` auf die aktuelle UTC-Zeit.
     So muss weder das CLI noch die App an jeder Pin-Stelle daran denken.
   - Migration beim Öffnen, idempotent, in `BEGIN IMMEDIATE`: fehlende Spalten per
     `ALTER TABLE … ADD COLUMN` (geprüft über `PRAGMA table_info`), dann `uid` für Zeilen ohne
     Kennung füllen. CLI und App können gleichzeitig öffnen. Die zweite Migration findet nichts
     mehr zu tun, `busy_timeout` überbrückt die Sperre. Journal-Modus bleibt.
   - Das CLI setzt `uid` bei jedem neuen Eintrag (`uuid.uuid4()`), die App ebenso
     (`crypto.randomUUID()`).
   Alternative: Kennung aus `(Gerät, id)`. Verworfen, weil dafür eine Geräte-ID nötig wäre und
   die Kennung beim Kopieren einer DB nicht mehr eindeutig ist.
2. **Sortierung nach Zeitpunkt:** Alle „neueste“-Abfragen in CLI und Store werden
   `ORDER BY julianday(ts) DESC, id DESC`. SQLite rechnet den Offset in `ts` dabei um. Ein Index
   auf einen Ausdruck lohnt sich bei einigen tausend Zeilen nicht. Alternative: beim Einfügen
   nach `ts` einsortieren. Mit `INTEGER PRIMARY KEY` geht das nicht.
3. **Protokoll: ein Endpunkt `POST /api/v1/sync`**, Zod-geprüft auf beiden Seiten:
   - Anfrage: `{ since: cursor | null, entries: Entry[≤500], recaps: Recap[≤500],
     pins?: { changedAt, items: Pin[≤4] } }`
   - Antwort: `{ accepted: { entries: uid[], recaps: uuid[] }, entries: Entry[], recaps:
     Recap[], pins: { changedAt, items }, cursor, more: boolean }`
   - Der Server speichert per `INSERT OR IGNORE` auf `(owner, uid)` und vergibt eine
     fortlaufende `seq` je Zeile. `cursor` ist die höchste ausgelieferte `seq`. Die Antwort
     enthält auch die eigenen, gerade hochgeladenen Zeilen; der Client fügt per `uid`
     `INSERT OR IGNORE` ein und markiert `accepted` als `synced_at`. Bei `more` folgt sofort die
     nächste Runde.
   - Pins: Last-Writer-Wins über die ganze Menge. Der Client schickt seine Menge nur, wenn
     sein `pins_changed_at` neuer ist als der zuletzt vom Server gesehene Stand. Der Server
     behält die neuere Menge und gibt immer seinen Stand zurück. Ist der neuer, ersetzt der
     Client seine `pins` in einer Transaktion und setzt danach `pins_changed_at` auf den
     Server-Wert, damit der Trigger keinen neuen Stand vortäuscht.
   Alternative: REST je Ressource (`GET /entries?since`, `POST /entries`, `PUT /pins`). Das
   wären mehr Runden und mehr Fehlerfälle für denselben Zweck.
4. **Sync im Dienst, nicht im Kern:** `src/services/logbuch/main/sync.ts`, Electron-frei
   (`fetch`, `auth`, `now` injiziert), gestartet von `runtime.ts`. Auslöser: Dateiänderung
   (vorhandener Watcher, 2 s entprellt), `ctx.schedule(60_000)`, `ctx.auth.onChange`, Start.
   Immer nur ein Lauf gleichzeitig; ein Auslöser während eines Laufs merkt einen Folgelauf vor.
   Nach Fehlern wartet er mit Backoff (bis 5 Minuten).
5. **Benutzerbindung:** Beim ersten erfolgreichen Abgleich schreibt der Client `owner_sub` aus
   `ctx.auth.user().sub`. Weicht er ab, startet kein Lauf (Zustand `ownerMismatch`). Eine
   Funktion zum Lösen (DB „übergeben“) kommt erst, wenn sie gebraucht wird.
6. **Sichtbarkeit:** Neue Methode `syncStatus` →
   `{ state: 'off' | 'idle' | 'syncing' | 'pending' | 'error' | 'ownerMismatch', lastSyncAt,
   pending, reason? }` und Event `syncChanged`. Der Renderer zeigt das als Readout in der
   Befehlsreihe der logbuch-Seiten (Gründe übersetzt unter `services.logbuch.sync.*`,
   technische Meldung in `.lc-verbatim`). Der Dienststatus bleibt dabei unberührt, sonst würde
   ein Netzfehler die ganze logbuch-Seite durch einen Alarm ersetzen.
7. **Server-Konfiguration:** `LOGBUCH_API_URL` (env, wie `NOTES_API_URL`: http(s) ohne Pfad)
   > Dienst-Einstellung `serverUrl`. Ohne beide ist der Abgleich `off` und es gibt keine
   Netzanfragen.
8. **NEU ANLEGEN:** Methode `createDb` legt die Datei über das Schema des Stores an (gleiches
   SQL wie das CLI) und stößt einen Abgleich an. Erlaubt nur bei aktivem Abgleich (angemeldet,
   Server konfiguriert, kein `LOGBUCH_DB`-Pfad in einem nicht existierenden Ordner). So bleibt
   die bisherige Absicherung gegen Tippfehler im Pfad bestehen.
9. **Repo `logbuch-api`** (eigenes Repo neben `notes-api`, gleicher Aufbau): Node 24 mit
   Type-Stripping, `node:http`, `node:sqlite`, `zod`, `jose`. Tabellen `entries` (owner, uid,
   seq, Felder wie lokal, `received_at`), `recaps` (owner, uuid, seq, …), `pins` (owner,
   changed_at, items JSON). JWT-Prüfung wie notes-api (Issuer, Audience `logbuch-api`, Gruppe).
   `GET /healthz`, `POST /api/v1/sync`, `docs/api.md`. Docker-Compose im Netz des
   Reverse-Proxys, eigene Subdomain, Bind-Mount für `data/`, tägliche DB-Kopie, `deploy.sh`.
   `tool/dev-stack.ts` mit Test-Issuer für die Tests dieses Repos.

## Risks / Trade-offs

- [Falsche Uhr eines Geräts verfälscht den aktuellen Stand] → `ts` kommt von der Systemuhr
  (NTP-synchron). Akzeptiert; der Verlauf zeigt beide Einträge.
- [Migration und gleichzeitiges Schreiben der Hooks] → `BEGIN IMMEDIATE` plus `busy_timeout`
  10 s. Test: zwei Prozesse öffnen eine alte DB gleichzeitig.
- [Großer erster Upload] → Batches zu 500, `more`-Schleife. Ein Abbruch ist dank
  `synced_at`/`INSERT OR IGNORE` unkritisch.
- [`cwd` und Session-IDs landen auf dem Server] → Eigener Server, nur für den Benutzer selbst.
  Im ADR erwähnt.
- [Pins: gleichzeitiges Anheften auf zwei Geräten] → Die spätere Menge gewinnt ganz, ein Pin
  des anderen Geräts kann verschwinden. Bei vier Pins und einem Benutzer akzeptiert.
- [Ein DB-Wechsel per `dbPath` zeigt auf die DB eines anderen Benutzers] →
  `owner_sub`-Prüfung sperrt den Abgleich.
- [Sortierung nach `ts` ändert die heutige Ausgabe von `logbuch wo`] → Bei einem Gerät sind
  `ts` und `id` gleich geordnet; nur Einträge mit von Hand gesetztem `ts` würden sich
  verschieben. Die Python-Tests prüfen die alte Erwartung mit.

## Migration Plan

1. logbuch-api bauen und lokal testen (dev-stack, Test-Issuer).
2. CLI und App mit Schema-Migration ausliefern. Die echte DB wird beim ersten Öffnen migriert;
   vorher eine Kopie von `~/.logbuch/logbuch.db` ablegen (Schritt im Ablauf, nicht
   automatisch).
3. Mit Patricks OK: Audience-Mapper `logbuch-api` am Client `tricorder` (Admin-UI), Deploy von
   logbuch-api, `serverUrl` in der App setzen. Erst den Mac abgleichen lassen, dann den PC.

Rollback: `serverUrl` leeren, dann ist der Abgleich aus. Die zusätzlichen Spalten stören die
alte App nicht, sie selektiert Spalten mit Namen. Die alte CLI-Version würde beim Einfügen kein
`uid` setzen; die nächste neue Version ergänzt es.

## Open Questions

- Subdomain und Name des Containers für logbuch-api: beim Deploy mit Patrick festlegen
  (ändert weder Specs noch Tasks).
- Off-Host-Backup der Server-DB: dieselbe offene Lücke wie bei notes-api.
