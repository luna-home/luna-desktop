# Plan: Dienst NOTIZEN (Karten wie bei Trello) mit eigenem Server auf jupiter

> **Stand 2026-12-11:** Der Login gehört nicht mehr dem Dienst, sondern der App
> (`openspec/changes/app-login-avatar/`). notes holt sein Token über `ctx.auth.accessToken()`,
> hat kein `login`/`logout` und keinen eigenen Refresh-Token mehr (alte `refreshToken@<url>`
> löscht er einmal). Gründe für `unconfigured` sind jetzt `serverMissing`, `signedOut`,
> `tokenRejected` (zweimal 401) und `forbidden`. Was unten zu `auth.ts`, `login`/`logout` und
> `loginRequired` steht, ist damit überholt.

## Kontext

Patrick will eigene Erinnerungen als Karten wie Post-its, ähnlich wie bei Trello. Die Karten
laufen durch die Spalten NEU → BEARBEITUNG → BLOCKED → FERTIG und werden danach archiviert oder
gelöscht. Dazu kommt eine Kartenart **INFO / ZU LESEN** (z. B. ein Link für später) ohne Workflow:
Sie hat eine eigene Spalte, wird als gelesen markiert und dann archiviert.

Die Daten liegen **nicht lokal**, sondern auf jupiter. So sehen der Tricorder auf Mac und PC und
später eine Android-App (Flutter, wie `luna-mobile`) denselben Stand. Das logbuch bleibt lokal.

Festgelegt mit Patrick (2026-12-03):

- Server: jupiter, eigene Subdomain `notes.kuckelsberg.de`, Login über Keycloak (Realm
  `kuckelsberg`).
- Clients: Electron (Tricorder), später eine Android-App. Eine Web-Version gibt es nicht.
- Eine Karte hat Titel, Notiz (mit Spiegelstrichen), Fälligkeit mit Erinnerung, Farbe,
  Projekt/Label, Referenz-URL, Drag & Drop und die Art AUFGABE oder INFO.
- Der Server bekommt ein **eigenes Repo** `luna/services/notes-api`.
- Ist jupiter nicht erreichbar: **Red Alert, der letzte Stand bleibt lesbar**, Änderungen sind
  gesperrt.
- Name: NOTIZEN (en: NOTES), Dienst-ID `notes`.

## Architektur

```
Tricorder (Mac/PC)                          jupiter
 Renderer ──IPC──> Main: Dienst notes ──HTTPS + Bearer-JWT──> nginx-proxy ──> notes-api (Node 24)
                    │  Login: System-Browser,                          │   node:sqlite, data/notes.db
                    │  PKCE, Loopback                                  │   prüft JWT gegen Keycloak-JWKS
                    └─ Refresh-Token in ctx.secrets           Keycloak (Realm kuckelsberg)
Android-App (später) ──────────── dieselbe API, dasselbe Login (AppAuth) ──┘
```

**Auth:** Die API prüft das Access-Token selbst (Issuer, Audience `notes-api`, Gruppe
`/luna/portal-users`) und nimmt die Karten pro Keycloak-`sub`, wie die Werkbank. oauth2-proxy
kommt bewusst **nicht** davor. Seine Cookie-Session passt zu Browsern, aber nicht zu
nativen Clients: Electron und Android schicken beide ein Bearer-Token. Gebraucht wird ein öffentlicher Keycloak-Client
`tricorder` mit Authorization Code + PKCE S256, Redirect `http://127.0.0.1/*` (Loopback nach
RFC 8252), Scope `offline_access`, damit der Desktop angemeldet bleibt, sowie Audience- und
Gruppen-Mapper. Den Client legst du in der Admin-UI an (Admin mit 2FA, `kcadm` geht nicht).

**Live-Abgleich zwischen Geräten:** Der Renderer pollt wie bei `ports` per
`refetchInterval` (10 s, nur bei sichtbarem Fenster). `GET /cards` liefert ein `ETag`
(Revision des Boards), sodass ein unveränderter Stand nur `304` kostet. Gleichzeitige Änderungen
fängt eine `version` je Karte ab: Bei einer Abweichung antwortet der Server mit `409`, der Client
lädt neu und zeigt „KARTE WURDE WOANDERS GEÄNDERT“.

## Teil 1: Repo `luna/services/notes-api` (neu)

- Node 24 mit TypeScript über Type-Stripping (kein Build-Schritt), `node:http` und
  `node:sqlite`. Als Abhängigkeiten nur `zod` (Verträge) und `jose` (JWT/JWKS). Tests mit
  `node:test`, Projektstandard nach `luna:web-project-setup` (`.nvmrc`, `.envrc`,
  `.env.*.example`).
- **Tabelle `cards`:** `id` (uuid), `owner` (sub), `kind` (`task`|`info`), `title`, `note`,
  `column` (`new`|`doing`|`blocked`|`done`, bei `info` NULL), `read_at`, `color`, `label`, `url`,
  `due_at` (ISO mit Offset wie im logbuch), `position` (REAL, für die Reihenfolge),
  `archived_at`, `created_at`, `updated_at`, `version`. Dazu eine Tabelle `meta` mit der
  Board-Revision je Owner.
- **API** (`/api/v1`, JSON, Zod-geprüft, Fehler als `{ code, message }`):
  - `GET /cards?archived=0|1` (mit ETag)
  - `POST /cards`
  - `PATCH /cards/:id` (`version` ist Pflicht)
  - `POST /cards/:id/move` mit `{ column, afterId, version }`: Der Server rechnet die Position
    aus und normiert sie bei Bedarf neu.
  - `POST /cards/:id/archive` und `/restore`
  - `DELETE /cards/:id`
  - `GET /labels`
  - `GET /healthz` (ohne Auth)
- Der Vertrag steht in `src/contract.ts`, dazu `docs/api.md` für die Android-App.
- **Betrieb:**
  - `docker-compose.yml`: ein Container `notes-api` im Netz von `nginx-proxy` mit
    `VIRTUAL_HOST`/Let's Encrypt wie die anderen Subdomains; der Wildcard-DNS-Eintrag deckt
    `notes` schon ab.
  - Bind-Mount `./data` unter `/home/luna/srv/notes/`.
  - Täglich eine Kopie der DB in `data/backup/` (wie die Werkbank). Off-Host-Backup bleibt offen.
  - Deploy mit `deploy.sh`: rsync ohne `.env` und `data/`, dann `docker compose up -d --build`.
  - Bei Bedarf eine vhost.d-Datei für die Header-Puffer.
- ADR-Eintrag in `luna-ai-plugin/docs/decisions.md`, den Dienst in `docs/hosts.md` nachtragen.

## Teil 2: Dienst `notes` im Tricorder

Neuer Ordner `src/services/notes/` nach dem bekannten Muster (`manifest.ts`, `contract.ts`,
`main.ts`, `main/`, `ui/`, `locales/`) plus eine Zeile in `src/services/registry.ts`.

- **Manifest:** `kind: 'remote'` (zum ersten Mal genutzt), eine freie Farbe (nicht `orange`
  wie logbuch und nicht `mauve` wie ports), `order: 30`.
- **Vertrag** (`contract.ts`):
  - Die Methoden spiegeln die API: `list`, `archived`, `create`, `update`, `move`, `archive`,
    `restore`, `remove`, `markRead`, `labels`, `login`, `logout`.
  - Event `changed`.
  - Settings `{ serverUrl: string | null }`.
  - Die Kartenschemas sind eine Kopie von `notes-api/src/contract.ts`. Ein Vertragstest prüft
    sie gegen die laufende API (siehe Verifikation).
- **Main** (`main/`):
  - `api.ts`: HTTP-Client über Electron `net.fetch`, injizierbar für Tests. Er hängt das Token
    an, erneuert es bei `401` einmal per Refresh und übersetzt Fehler in Codes.
  - `auth.ts`: PKCE-Login. Ein Loopback-Server auf `127.0.0.1` mit zufälligem Port öffnet
    `shell.openExternal` und tauscht den Code gegen Tokens. Der Refresh-Token kommt in
    `ctx.secrets`, das Access-Token bleibt nur im Speicher.
  - `runtime.ts`: setzt den Status:
    - `unconfigured`: `serverMissing` (keine URL) oder `loginRequired`
    - `offline`: `unreachable` (Netzfehler oder 5xx), Detail ist die technische Meldung
    - `online`
  - Prüft jupiter alle 60 s per `ctx.schedule`. Wird er wieder erreichbar, folgt `online`, und
    der Renderer lädt neu.
  - Hält den letzten Kartenstand im Speicher, damit er im Red Alert lesbar bleibt.
  - **Erinnerungen:** Jede Minute prüft der Dienst fällige Karten aus dem letzten Stand und
    meldet sie per `ctx.notify`, einmal je Karte und `due_at` auf diesem Gerät. Die gemeldeten
    Schlüssel merkt er sich in den Dienst-Einstellungen, damit nach einem Neustart nichts doppelt
    kommt. Mac und PC melden dabei jeweils selbst.
- **Neue Umgebungsvariable `NOTES_API_URL`** (überschreibt `serverUrl`, für Dev und Tests gegen
  eine lokale API). Sie kommt nach CLAUDE.md in alle `.env.*.example`, in `src/main/app-env.ts`
  (Schema plus Test in `pure.spec.ts`), in `src/main/env.d.ts` und in die Liste in `CLAUDE.md`.
- **UI** (`ui/routes.ts`, Luna Console, `data-lc-density` wie im logbuch):
  1. **TAFEL** (`''`):
     - Fünf Spalten NEU · BEARBEITUNG · BLOCKED · FERTIG · INFO in einem intrinsischen Grid,
       das auf schmalen Fenstern umbricht.
     - Spaltenkopf als Pill mit Anzahl (`03`).
     - Eine Karte ist eine **farbige Form** in ihrer Farbe mit Ink-Text: Titel, Label,
       Fälligkeit (tabellarisch, überfällig = rot) und ein URL-Kennzeichen.
     - Darüber eine `.lc-chips`-Reihe: NEUE KARTE, NEUE INFO, ARCHIV, Label-Filter, ABMELDEN.
     - Drag & Drop innerhalb und zwischen den Spalten mit `vue-draggable-plus` (SortableJS,
       kann auch Touch). Als Tastatur-Alternative gibt es Verschiebe-Chips in der Karte.
  2. **KARTE** (`:id`):
     - Formular mit `LcField` (Titel, URL, Label mit Vorschlägen) und `LcFieldArea` (Notiz),
       Farbwahl als `LcOptionPill`-Reihe und ein Feld für die Fälligkeit.
     - Befehle: SPEICHERN, URL ÖFFNEN (System-Browser über den vorhandenen
       `setWindowOpenHandler`), → Spalte, GELESEN (nur INFO), ARCHIVIEREN, LÖSCHEN.
     - LÖSCHEN braucht zwei Taps, nach dem Muster von `DoneView.vue` mit `LcCommandTile`.
  3. **NEU** (`neu?art=info`): dasselbe Formular.
  4. **ARCHIV** (`archiv`): Liste mit WIEDERHERSTELLEN und LÖSCHEN (zwei Taps).
- **Alerts:**
  - `alerts.unconfigured`: Hinweis mit Chip ANMELDEN bzw. Feld für die Server-URL, Muster
    `logbuch/ui/components/SetupNotice.vue`.
  - `alerts.offline`: `LcNotice` mit Ursache und Abhilfe, darunter die Tafel **nur lesend**
    aus dem letzten Stand.
- **Neue Komponenten:** Datum/Zeit-Variante für `LcField` (`type="datetime-local"`, nur Tokens).
  Die Karte als Form entsteht als `NoteCard.vue` im Dienst. Gestaltung und Größe beurteilen wir
  gemeinsam in `pnpm dev`.
- Texte in `ui/locales/{de,en}.json` einschließlich `reasons.*` und `errors.conflict`.

## Reihenfolge

1. Diesen Plan nach `docs/plan-notes.md` legen. Repo `notes-api` anlegen (`git init`, lokal,
   noch ohne Remote).
2. notes-api: Schema, Store, Routen, JWT-Prüfung, Tests mit lokal signierten Tokens.
3. Tricorder: Vertrag, Main-Teil (api, auth, runtime, Erinnerungen) und Node-Tests gegen eine
   Fake-API.
4. Tricorder-UI: Tafel, Karte, Archiv, Alerts, Drag & Drop, Web-Tests.
5. Lokaler Gesamtlauf: notes-api lokal mit einem Test-Issuer, Tricorder per `NOTES_API_URL`,
   Playwright-Ablauf.
6. **Mit deinem OK:** Keycloak-Client `tricorder` anlegen (du, Admin-UI), Deploy auf jupiter,
   ADR und hosts.md. Dann ein echter Login aus dem Tricorder.
7. CLAUDE.md beider Repos, Vereinfachen mit code-simplifier. Commits nur nach OK.

## Offene Punkte (beim Bau klären)

- Erlaubt Keycloak in der laufenden Version Loopback-Redirects mit beliebigem Port? Wenn
  nicht, nimmt der Client einen festen Port. **Geklärt am 2026-12-04 mit dem lokalen
  Keycloak 26.2:** Redirect `http://127.0.0.1/*` nimmt jeden Port an. Beim Deploy einmal am
  produktiven Keycloak bestätigen (dessen Version ist hier nur aus `srv/luna_backend`
  übernommen).
- Off-Host-Backup für `notes/data` (dieselbe Lücke wie bei der Werkbank).
- Erinnerungen per Push auf Android sind Teil der Android-App, nicht dieses Plans.

## Verifikation

- **notes-api:** `node --test`. Geprüft werden CRUD, `move`/Position, der Versionskonflikt
  `409`, ETag/`304`, die JWT-Ablehnung (falscher Issuer, falsche Audience, fehlende Gruppe,
  abgelaufen) und die Trennung der Owner.
- **Tricorder:**
  - `pnpm test`: Vertrag des Dienstes, Statuswechsel online/offline/unconfigured,
    Token-Refresh bei `401`, Erinnerungen einmalig, UI-Tests für Tafel, Formular,
    Zwei-Tap-Löschen und Offline nur lesend, Locale-Parität.
  - `pnpm type-check` und `pnpm lint`.
- **Vertragstest:** Startet `../notes-api` lokal mit Temp-DB und Test-Issuer, sofern das
  Verzeichnis vorhanden ist (wie der logbuch-Vertragstest gegen das Python-CLI). Der Dienst legt
  an, verschiebt, archiviert und löscht, die API bestätigt jeden Schritt.
- **Playwright** (`e2e/notes.spec.ts`): TAFEL → neue Karte → per Drag & Drop nach BEARBEITUNG →
  eine Änderung direkt an der API erscheint per Poll → API stoppen → Red Alert, Tafel lesbar,
  Änderungen gesperrt → API starten → online → archivieren → im Archiv löschen.
- **Ende zu Ende nach dem Deploy:** echter Login über Keycloak auf dem Mac, eine Karte anlegen,
  `curl https://notes.kuckelsberg.de/healthz`. Dazu ein Windows-Build, den du auf dem PC
  testest.

## Lokale Testumgebung mit eigenem Keycloak (2026-12-04)

### Kontext

Bisher meldet sich der Tricorder lokal nur beim Test-Issuer von `notes-api/tool/dev-stack.ts` an.
Der leitet sofort weiter, ohne Login-Seite und ohne Keycloak. Patrick will auf seinem Mac eine
**volle Testumgebung mit echtem lokalem Keycloak**, nach dem Vorbild von
`kompas/proj/platform-landingpage`. Dort steht Keycloak in der `docker-compose.yml`, der Realm wird
aus einer JSON-Datei importiert, die Testnutzer haben feste IDs und Tests ohne laufenden Dienst
werden übersprungen. Erst beim Deploy wechselt die Umgebung auf das produktive Keycloak.

Entschieden (2026-12-04):

- Eigenes Keycloak in `notes-api`. Das Keycloak von luna-portal wird nicht mitgenutzt.
- Die schnellen Tests bleiben beim Test-Issuer. Dazu kommt ein Playwright-Test mit echtem Login
  über die Keycloak-Seite, der übersprungen wird, wenn Keycloak nicht läuft.

Belegte Ports auf dem Mac:

| Port | belegt durch          |
| ---- | --------------------- |
| 8180 | Landing-Page-Keycloak |
| 8181 | luna-portal-Keycloak  |
| 3000 | kompas-invoice        |

Daraus folgt: Keycloak läuft auf **8182**, die API lokal auf **3080**. Das produktive Luna-Keycloak
läuft in Version 26.2 (`srv/luna_backend/docker`), deshalb nimmt auch das lokale **26.2**. Damit
lässt sich der offene Punkt „Loopback-Redirect mit beliebigem Port“ in derselben Version klären.

### Teil 1: notes-api

- **`docker-compose.dev.yml`** (nur Dev; der Kopfkommentar sagt: feste Admin-Daten, kein TLS,
  nie öffentlich):
  - Dienst `keycloak` mit `quay.io/keycloak/keycloak:26.2` und `start-dev --import-realm`.
  - Admin-Zugang `admin`/`admin`.
  - Port `${NOTES_KEYCLOAK_PORT:-8182}:8080`.
  - `./keycloak/kuckelsberg-realm.json` read-only nach `/opt/keycloak/data/import`.
  - Die prod-`docker-compose.yml` bleibt unverändert.
- **`keycloak/kuckelsberg-realm.json`**: spiegelt das, was die README für Prod verlangt.
  - Realm `kuckelsberg` (gleicher Name wie in Prod, die Issuer-URL unterscheidet sich nur im Host),
    `sslRequired: none`, Locale `de`, Token-Laufzeiten wie im Realm-Export von luna-portal
    (Access 300 s).
  - Client `tricorder`:
    - öffentlich, nur Standard Flow, keine Direct Access Grants
    - PKCE S256, Redirect `http://127.0.0.1/*`
    - Mapper `audience` (`oidc-audience-mapper`, `notes-api`, nur im Access-Token)
    - Mapper `groups` (`oidc-group-membership-mapper`, `full.path: true`)
    - `offline_access` als optionaler Scope, wie Keycloaks Standard
  - Gruppe `/luna` mit Untergruppe `portal-users`.
  - Testnutzer mit **festen IDs**, damit `sub` und damit die Karten in `data/notes.db` einen
    Neuimport überstehen; Passwort jeweils `test`:
    - `tester`: in `/luna/portal-users`, sieht die Tafel
    - `ohne`: nicht in der Gruppe, landet auf `forbidden`
  - Beide Nutzer bekommen `default-roles-kuckelsberg`, darin steckt `offline_access`.
- **`package.json`-Skripte** (Muster der Landing Page):
  - `kc:up`: `docker compose -f docker-compose.dev.yml up -d`
  - `kc:down`
  - `kc:reset`: Container entfernen und neu starten, wenn sich die Realm-Datei geändert hat
  - `dev`: neu `node --watch src/server.ts`, die API gegen das lokale Keycloak, Werte aus
    `.env.local` über direnv
  - `dev:fake`: der bisherige `node tool/dev-stack.ts`, falls es ohne Docker gehen soll. Die Tests
    des Tricorders rufen `tool/dev-stack.ts` direkt auf und sind davon nicht betroffen.
- **`.env.local.example`**: diese Werte werden aktiv statt auskommentiert:

  | Variable          | Wert                                                                                                           |
  | ----------------- | -------------------------------------------------------------------------------------------------------------- |
  | `PORT`            | `3080`                                                                                                         |
  | `DATA_DIR`        | `$PWD/data` (absolut, git-ignoriert; ob direnvs `dotenv` `$PWD` auflöst, prüfe ich, sonst Default in `.envrc`) |
  | `OIDC_ISSUER_URL` | `http://localhost:8182/realms/kuckelsberg`                                                                     |
  | `REQUIRED_GROUP`  | `/luna/portal-users`                                                                                           |

  `.env.test.example` und `.env.prod.example` erklären ihre Rolle dazu. Prod läuft weiter über
  `.env` auf jupiter (`.env.example`).

- **`tool/kc-login.ts`** (klein, nur Dev): Login als `tester` per Code-Flow + PKCE gegen das lokale
  Keycloak, indem das Login-Formular per `fetch` abgeschickt wird. Gibt ein Access-Token aus, für
  `curl` gegen die API und für einen Node-Test.
- **`test/keycloak.test.ts`**: wird übersprungen, wenn `http://localhost:8182` nicht antwortet.
  - echtes Token von Keycloak → API mit `createVerifier`: 200 für `tester`
  - 403 für `ohne` (Gruppe fehlt)
  - Audience und Issuer werden echt geprüft
- README und CLAUDE.md: Abschnitt „Lokales Keycloak“ mit Ports, Testnutzern und dem Ablauf
  `kc:up` → `pnpm dev`.

### Teil 2: Tricorder

- **`.env.local.example`**: `NOTES_API_URL=http://localhost:3080`, mit dem Hinweis auf
  `pnpm kc:up && pnpm dev` in `../notes-api`. `.env.test.example` bleibt leer, weil die
  e2e-Tests die API selbst starten.
- **`e2e/notes-keycloak.spec.ts`** (neu): wird übersprungen, wenn `../notes-api` oder das Keycloak
  auf 8182 fehlt.
  - Startet die echte API (`src/server.ts`) mit Temp-`DATA_DIR`, freiem Port und
    `OIDC_ISSUER_URL` auf das lokale Keycloak. Neue Funktion in `e2e/notes-api.ts` neben
    `notesStack()`.
  - Die App läuft mit `NOTES_API_URL` auf diese API. `shell.openExternal` merkt sich per
    `app.evaluate` nur die URL. Ein eigenes Electron-Fenster geht nicht, weil `guardContents` in
    `src/main/window.ts` die Navigation sperrt.
  - Ablauf im Playwright-Chromium (ist installiert):
    1. URL öffnen, als `tester`/`test` einloggen.
    2. Keycloak leitet auf den Loopback-Callback; die TAFEL erscheint.
    3. Karte anlegen, Neustart der App: ohne neuen Login wieder angemeldet (Refresh-Token mit
       `offline_access`).
    4. ABMELDEN.
    5. Als `ohne` einloggen: Yellow Alert „forbidden“.
  - Der Test klärt nebenbei, ob Keycloak 26.2 den Loopback-Redirect mit zufälligem Port annimmt.
    Wenn nicht, stelle ich `oidc.ts` auf einen festen Port um und lege die Änderung vorher vor.
- `CLAUDE.md` (Abschnitt Tests und `NOTES_API_URL`) und `docs/plan-notes.md` nachziehen.

### Unverändert

- Prod: `docker-compose.yml`, `deploy.sh` und `.env.example` von notes-api. Beim Deploy zeigt
  `.env` auf jupiter auf `auth.kuckelsberg.de`, den Client `tricorder` legst du dort in der
  Admin-UI an (README).
- Die Test-Issuer-Tests (`api-contract.spec.ts`, `e2e/notes.spec.ts`, notes-api `node --test`).
- Keine Commits, nichts auf jupiter.

### Verifikation

1. `pnpm kc:up` in notes-api. Dann:
   - `curl localhost:8182/realms/kuckelsberg/.well-known/openid-configuration`
   - `node tool/kc-login.ts`: Token mit `aud` `notes-api` und `groups` `/luna/portal-users`
2. `pnpm test` in notes-api: 17 alte Tests plus die Keycloak-Tests, grün. Mit gestopptem Keycloak
   werden die neuen Tests übersprungen statt rot.
3. Tricorder: `pnpm test`, `pnpm lint` und `pnpm type-check` grün.
4. `pnpm test:e2e` mit laufendem Keycloak: der neue Test ist grün, der alte notes-Test weiterhin.
5. Manuell, mit Timeout und danach beendet:
   - `pnpm dev` in notes-api und im Tricorder mit `.env.local`, Temp-`TRICORDER_USER_DATA`
   - Login über die echte Keycloak-Seite, Screenshot der Tafel nach `docs/`
