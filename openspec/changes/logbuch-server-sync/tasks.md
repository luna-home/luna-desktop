# Tasks: logbuch auf dem Luna-Server, je Benutzer abgeglichen

Voraussetzung: `app-login-avatar` ist umgesetzt (`ctx.auth`).

## 1. Schema und Sortierung im CLI (Quelle der Wahrheit)

- [ ] 1.1 `bin/logbuch`: Spalten `entries.uid`, `entries.synced_at`, `recaps.synced_at`,
      Tabelle `sync_state`, Trigger auf `pins`, idempotente Migration in `BEGIN IMMEDIATE`,
      `uid` bei jedem neuen Eintrag; Tests in `tests/test_logbuch.py` (alte DB migriert, zweite
      Migration ist ein No-op, zwei Prozesse gleichzeitig, Trigger setzt `pins_changed_at`) mit
      `LOGBUCH_DB=<temp>`.
- [ ] 1.2 `bin/logbuch`: alle „neueste“-Abfragen auf `ORDER BY julianday(ts) DESC, id DESC`;
      Tests für die Szenarien aus `specs/logbuch-ordering` (spät angekommener älterer Eintrag,
      Offsets über die Zeitumstellung, Abschluss von einem anderen Gerät);
      `python3 -m unittest discover -s tests` grün.

## 2. Store der App

- [ ] 2.1 `src/services/logbuch/main/store.ts`: Schema-Spiegel, dieselbe Migration, `uid` beim
      Einfügen, Sortierung nach `ts`; `store.spec.ts` und `cli-contract.spec.ts` (CLI und Store
      sehen dieselben Zeilen und dieselbe Reihenfolge) grün.
- [ ] 2.2 Store-Funktionen für den Abgleich: ungesendete Einträge/Recaps lesen, als gesendet
      markieren, fremde Zeilen per `uid` einfügen, Pins ersetzen (mit Rücksetzen von
      `pins_changed_at`), `sync_state` lesen/schreiben; Node-Tests je Funktion.

## 3. Repo logbuch-api

- [ ] 3.1 Repo `luna/services/logbuch-api` anlegen (`git init`, ohne Remote) nach dem Aufbau
      von `notes-api` (`.nvmrc`, `.envrc`, `.env.*.example`, `src/contract.ts`, `src/env.ts`),
      CLAUDE.md und README; prüfen: `node --test` läuft leer grün.
- [ ] 3.2 Store und `POST /api/v1/sync` (Batches, `seq`/Cursor, `INSERT OR IGNORE`, Pins
      Last-Writer-Wins, Owner-Trennung), JWT-Prüfung (Issuer, Audience `logbuch-api`, Gruppe),
      `GET /healthz`; `node:test` für jedes Szenario aus `specs/logbuch-sync`, das den Server
      betrifft, plus JWT-Ablehnungen.
- [ ] 3.3 `tool/dev-stack.ts` (API + Test-Issuer, Temp-DB), `docs/api.md`, `Dockerfile`,
      `docker-compose.yml`, `deploy.sh`, tägliche DB-Kopie; prüfen: `docker compose build`
      lokal, dev-stack startet und antwortet auf `/healthz`.

## 4. Abgleich im Dienst

- [ ] 4.1 `LOGBUCH_API_URL` in `src/main/app-env.ts` (Schema plus Test in `pure.spec.ts`),
      `env.d.ts`, allen `.env.*.example`, CLAUDE.md; Dienst-Einstellung `serverUrl` in
      `contract.ts`.
- [ ] 4.2 `src/services/logbuch/main/sync.ts` (Läufe, Auslöser, ein Lauf gleichzeitig, Backoff,
      Owner-Bindung, Zustände) und Verdrahtung in `runtime.ts`; Node-Tests gegen eine Fake-API
      für jedes Szenario aus `specs/logbuch-sync` (Abbruch mitten im Lauf, erster Abgleich mit
      800 Einträgen, Pins, anderer Benutzer, ohne Server keine Anfragen, Dienststatus bleibt
      `online`).
- [ ] 4.3 Methode `syncStatus`, Event `syncChanged`, Methode `createDb`; Vertragstest gegen
      `../logbuch-api/tool/dev-stack.ts` (übersprungen ohne Checkout), Muster
      `notes/__tests__/api-contract.spec.ts`.

## 5. UI

- [ ] 5.1 Readout für den Abgleichstand in der Befehlsreihe der logbuch-Seiten, Texte in
      `ui/locales/{de,en}.json`; Web-Tests für `off`, `idle`, `pending`, `error`,
      `ownerMismatch`.
- [ ] 5.2 `SetupNotice.vue`: Befehl NEU ANLEGEN nur bei aktivem Abgleich; Web-Test für beide
      Fälle.
- [ ] 5.3 Screenshots per CDP in Konsole und Portal (WO WAR ICH mit Abgleichstand, Yellow Alert
      mit NEU ANLEGEN).

## 6. e2e und Gesamtprüfung

- [ ] 6.1 `e2e/logbuch-sync.spec.ts`: logbuch-api dev-stack, zwei App-Starts mit zwei Temp-DBs
      („Mac“ und „PC“) und demselben Testbenutzer: Eintrag per CLI am Mac → erscheint am PC;
      Pin am PC → am Mac; API stoppen → kein Alarm, „AUSSTEHEND“; API starten → abgeglichen;
      PC ohne DB → NEU ANLEGEN → Themen vom Server.
- [ ] 6.2 `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm test:e2e`,
      `python3 -m unittest discover -s tests` grün.
- [ ] 6.3 CLAUDE.md (logbuch-Abschnitt: Abgleich, neue Spalten, Sortierung; Tests;
      Variablen), `docs/plan-notes.md` (Satz „Das logbuch bleibt lokal“ mit Verweis
      aktualisieren), neuer `docs/plan-logbuch-sync.md` als Kurzfassung mit Verweis auf diesen
      Change.

## Workflow follow-up

- Mit Patricks OK: Audience-Mapper `logbuch-api` am Client `tricorder` (lokaler Realm in
  `../notes-api/keycloak/` per Commit dort, produktiv per Admin-UI), Subdomain festlegen,
  logbuch-api deployen, ADR in `luna-ai-plugin/docs/decisions.md` und `docs/hosts.md`.
- Vor dem ersten echten Abgleich eine Kopie von `~/.logbuch/logbuch.db` ablegen; erst den Mac,
  dann den PC abgleichen.
- Change nach Review archivieren.
