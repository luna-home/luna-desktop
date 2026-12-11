# Proposal: logbuch auf dem Luna-Server, je Benutzer abgeglichen

## Why

Das logbuch ist Patricks roter Faden zwischen parallelen Themen. Es liegt aber nur in
`~/.logbuch/logbuch.db` auf einem Rechner: Was am Mac festgehalten wurde, fehlt am PC.
LUNA Desktop soll das System für alle eigenen Computer sein, also muss der Faden auf jedem
Gerät derselbe sein. Mit `app-login-avatar` kennt die App den Benutzer, und das logbuch kann
an ihn gekoppelt werden.

## What Changes

- **Lokal zuerst, dann Abgleich:** CLI, Claude-Hooks und App schreiben weiter in die lokale
  SQLite. Kein Schreibweg wartet aufs Netz, und das CLI braucht keinen Login. Der Main-Prozess
  von LUNA Desktop gleicht die DB im Hintergrund in beide Richtungen mit dem Server ab, für den
  angemeldeten Benutzer: Einträge, Recaps und angeheftete Themen.
- Neues Server-Repo **`logbuch-api`** (Muster `notes-api`: Node 24, `node:sqlite`, JWT gegen
  Keycloak, eigene Subdomain, eigener Container). Die Daten liegen je Keycloak-`sub`.
- **BREAKING (Schema)** `entries` und `recaps` bekommen eine geräteübergreifende Kennung und
  einen Abgleichstand, dazu eine Tabelle für den Abgleichzustand (Besitzer, Cursor, letzte
  Änderung der Pins). `bin/logbuch` (Quelle der Wahrheit) und `store.ts` migrieren alte DBs
  beim Öffnen automatisch.
- **BREAKING (Semantik)** „Neuester Eintrag eines Themas“ richtet sich nach dem Zeitpunkt `ts`
  statt nach der lokalen `id`. Sonst würde ein später nachgeladener, älterer Eintrag eines
  anderen Geräts den aktuellen Stand verdrängen. Gilt für CLI und App gleich.
- Die lokale DB gehört nach dem ersten Abgleich einem Benutzer. Meldet sich ein anderer
  Benutzer an, gleicht die App nicht ab und sagt das.
- Der Abgleichstand ist auf den logbuch-Seiten sichtbar (letzter Abgleich, ausstehende
  Einträge, Fehlerursache). Ein Abgleichfehler ist **kein** Alarm: das logbuch bleibt lokal
  voll nutzbar.
- Fehlt die lokale DB auf einem neuen Rechner, bietet der Yellow Alert bei aktivem Abgleich
  den Befehl NEU ANLEGEN an; danach füllt der Abgleich sie vom Server.
- Neue Umgebungsvariable `LOGBUCH_API_URL`, Dienst-Einstellung `serverUrl`.
- Weicht von `docs/plan-notes.md` („Das logbuch bleibt lokal“) ab, auf Patricks Wunsch
  (2026-12-04).

## Capabilities

### New Capabilities

- `logbuch-sync`: Abgleich der lokalen logbuch-DB mit dem Server je Benutzer: was abgeglichen
  wird, wann, ohne Duplikate, Pins geräteübergreifend, Benutzerbindung, Verhalten offline und
  ohne Konfiguration, Sichtbarkeit des Abgleichstands.
- `logbuch-ordering`: Welcher Eintrag eines Themas als aktueller Stand gilt, für CLI und App,
  auch bei Einträgen mehrerer Geräte.

### Modified Capabilities

(keine, es gibt noch keine Specs)

## Impact

- Hängt ab von `app-login-avatar` (`ctx.auth`, Token mit Audience `logbuch-api`).
- `bin/logbuch`: Schema-Migration, `uid` beim Einfügen, Sortierung nach `ts`, Tests in
  `tests/test_logbuch.py`.
- logbuch-Dienst: `main/store.ts` (Schema-Spiegel, Migration, Sortierung), neues
  `main/sync.ts`, `main/runtime.ts`, `contract.ts` (Methode `syncStatus`, Befehl
  `createDb`, Settings `serverUrl`), UI-Anzeige des Abgleichs, `SetupNotice.vue`, Locales,
  `cli-contract.spec.ts`.
- Umgebung: `src/main/app-env.ts`, `env.d.ts`, `.env.*.example`, CLAUDE.md.
- Neues Repo `luna/services/logbuch-api` mit Deploy auf dem Luna-Server; Keycloak:
  Audience-Mapper `logbuch-api` am Client `tricorder` (lokaler Realm in `../notes-api` und
  produktiv per Admin-UI).
- e2e: neuer Ablauf gegen eine lokale logbuch-api mit zwei Temp-DBs (zwei „Geräte“).
