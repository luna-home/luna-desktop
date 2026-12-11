# Design: Anmeldung für die ganze App, Avatar mit Kontextmenü

## Context

- notes hat heute den einzigen Login: `src/services/notes/main/oidc.ts` (Discovery, PKCE,
  Loopback auf `127.0.0.1` mit zufälligem Port, Refresh, `endSession`, `tokenUser`) und
  `main/runtime.ts` (Refresh-Token je Server-URL in `ctx.secrets`, Access-Token nur im Speicher,
  Status `unconfigured/loginRequired`). Issuer, Client-ID und Scope holt notes von
  `notes-api` (`GET /api/v1/auth-config`).
- Keycloak-Client `tricorder` (öffentlich, PKCE S256, Redirect `http://127.0.0.1/*`, Scope
  `offline_access`) existiert lokal im Realm von `../notes-api/keycloak/` und soll produktiv
  angelegt werden. notes-api prüft Audience `notes-api` und eine Gruppe.
- Der Rahmen: `App.vue` tauscht `LcPanel` (Kopie aus luna-design-system, **nicht von Hand
  ändern**, nur ein Default-Slot) gegen `PortalShell.vue` (eigener Code, Kopf-Pille mit Meta).
  Die Theme-Wahl steht heute auf START (`HomeView.vue`, `useThemeStore`).
- `ServiceContext` (`src/shared/define-service.ts`) hat kein Auth; `ServiceHost.createContext`
  baut ihn je Dienst.
- e2e: `e2e/app.ts` startet die App mit Temp-DB und Temp-userData. notes-e2e ersetzt
  `shell.openExternal` per `app.evaluate` durch ein `fetch` gegen den Test-Issuer von
  `../notes-api/tool/dev-stack.ts`.

## Goals / Non-Goals

**Goals:**

- Ein Login im Main-Prozess, den Renderer und alle Dienste teilen.
- notes ohne eigenen Login, ohne sein Verhalten sonst zu ändern.
- Avatar und Menü theme-frei geschrieben, in beiden Themes geprüft.
- Alle bestehenden e2e-Tests laufen weiter, ohne Abhängigkeit von `../notes-api`.

**Non-Goals:**

- Profilbild aus Keycloak (die Initialen reichen; `picture` gibt es im Realm nicht).
- Mehrere Konten oder Kontowechsel ohne Abmelden.
- Rechteprüfung in der App: Gruppen prüfen weiterhin die Server-APIs.
- Login im Python-CLI.

## Decisions

1. **Auth im App-Kern, nicht als Dienst.** Neues Modul `src/main/auth/`: `oidc.ts` (aus notes
   verschoben, unverändert, Electron-frei), `session.ts` (Zustand, Refresh, Speichern),
   `ipc.ts`. Zustand für den Renderer:
   `{ state: 'signedOut' | 'signingIn' | 'signedIn', user?: { sub, name, username, email },
   reason?: { code, detail }, issuerSource }`. Ein Dienst wäre der falsche Ort: Er hat einen
   eigenen Status mit Alarmlogik, und Dienste untereinander kennen sich nicht.
2. **Speicher:** Refresh-Token und die letzten Benutzerangaben (aus dem ID-Token) als Secret
   `app/auth@<issuer>` im `SecretStore` (eigener Abschnitt `app`, analog `forService`). Die
   Benutzerangaben braucht der Offline-Start, um ohne Token-Refresh Initialen zu zeigen. Ohne
   `safeStorage` bleibt alles nur im Speicher (heute dasselbe Verhalten bei notes).
3. **Issuer-Herkunft:** `LUNA_AUTH_ISSUER` (env, Zod: http(s)-URL **mit** Pfad, z. B. ein Realm)
   > `settings.app.authIssuer` > Build-Standard. Der Build-Standard kommt aus der
   Build-Umgebung, Variable `LUNA_AUTH_ISSUER_DEFAULT` (nur in `.env.prod`), per `define` in
   `electron.vite.config.mts` nur in den Main-Build. Das ist der erste Wert, der beim Bauen
   eingeht. *Umsetzung:* ursprünglich war dieselbe Variable `LUNA_AUTH_ISSUER` geplant; dann
   hätte jeder lokale Build (direnv lädt `.env.local`) den lokalen Keycloak als Standard
   eingebacken, auch `pnpm build:mac`, und der e2e-Fall „kein Server bekannt“ wäre nicht
   prüfbar. Alternative wäre nur die Einstellung, mit einem Adressfeld beim ersten Start. Das
   passt nicht zu „Pflicht-Login“ ohne Vorwissen und ist auf neuen Rechnern lästig. Client-ID
   (`tricorder`) und Scope (`openid profile email offline_access`) sind Konstanten.
4. **Ein Token für alle APIs.** Der Client `tricorder` bekommt Audience-Mapper je API
   (`notes-api`, später `logbuch-api`), das Access-Token trägt alle Audiences. `ctx.auth`:
   `user()`, `accessToken({ force? })` (wirft `AuthRequiredError` ohne Anmeldung),
   `onChange(cb)`. Erneuert wird zentral und einmal gleichzeitig (Logik aus
   `notes/main/runtime.ts` `accessToken()` übernommen). Alternative wären Token je Audience per
   Token-Exchange: in Keycloak umständlich und hier ohne Nutzen.
5. **Pflicht im Renderer, Dienste laufen trotzdem.** `App.vue` rendert ohne `signedIn` statt
   Rail und `RouterView` die `LoginView` im selben Rahmen (Rahmen mit `pages: []`). Die Dienste
   starten im Main wie bisher (Tray, ports und das Beobachten der logbuch-DB brauchen keinen
   Login); Dienste mit Server warten über `ctx.auth`. So bleibt der `ServiceHost`
   unverändert, und „Pflicht“ ist eine reine UI-Sperre. Der Router merkt sich die Zielroute und
   springt nach der Anmeldung dorthin.
6. **IPC:** `host:auth:state` (invoke), `host:auth:login`, `host:auth:logout`,
   `host:auth:set-issuer`, Event `host:auth:changed`. Preload: `window.tricorder.auth`
   `{ state(), login(), logout(), setIssuer(url), onChange(cb) }`. Jeder Aufruf liefert den neuen
   Zustand. *Umsetzung:* Ein gescheiterter Login ist kein IPC-Fehler, sondern `signedOut` mit
   `reason` (`loginFailed`, `loginTimeout`, `issuerUnreachable`, `issuerMissing`, `expired`),
   übersetzt unter `auth.reasons.*`; so bleibt `ServiceErrorCode` unverändert und der Grund
   steht auch nach einem Neustart des Fensters fest. Echte IPC-Fehler (ungültige Adresse:
   `invalid-input`) kommen weiter über den Umschlag.
7. **notes umbauen:** `login`, `logout`, `account.loggedIn` und `getAuthConfig`/`getEndpoints`
   entfallen; `api()` nimmt `ctx.auth.accessToken()`, bei zweimal `401` meldet es
   `unconfigured/tokenRejected` (Yellow Alert, App bleibt angemeldet). `ctx.auth.onChange`
   verwirft `cache` und löst `check()` aus. `SetupNotice` zeigt nur noch die Server-URL.
   Alte Secrets `refreshToken@<url>` von notes werden beim Start einmal gelöscht.
8. **Avatar-Platzierung:** Eigene Komponenten `src/renderer/components/AccountAvatar.vue`
   (Pill/Kreis mit Initialen, `aria-haspopup="menu"`, `aria-expanded`) und `AccountMenu.vue`
   (Menü mit `role="menu"`, Theme als `LcOptionPill`-Paar, ABMELDEN als `LcChip`; Theme-Logik
   aus `HomeView` übernommen). Portal: `PortalShell.vue` bekommt einen Slot `account` am Ende
   von `__meta`. Konsole: `LcPanel` hat keinen Slot und bleibt unangetastet; `App.vue` legt den
   Avatar absolut über die rechte obere Ecke des Rahmens (über der Kopfzeile, rechts neben
   Datum/Status, Abstände nur über Tokens). Größe und Lage beurteilen wir in `pnpm dev`. Ein
   Slot `header-end` in `LcPanel` geht danach als Beitrag an luna-design-system. Auf macOS
   bekommt der Avatar `-webkit-app-region: no-drag`, sonst schluckt der Drag-Streifen den Klick.
9. **e2e ohne `../notes-api`:** Ein kleiner OIDC-Test-Issuer `e2e/test-issuer.ts` (Discovery,
   Authorize leitet sofort mit Code auf den Loopback um, Token-Endpunkt mit lokal signiertem
   JWT, `end_session`, `invalid_grant` per Schalter). *Umsetzung:* signiert mit HS256 über
   `node:crypto` statt `jose`: Die App prüft keine Signaturen, so braucht das Repo kein Paket. `launchApp()` startet ihn,
   setzt `LUNA_AUTH_ISSUER` und meldet sich per `app.evaluate` an (wie notes-e2e heute).
   `launchApp({ signedIn: false })` für die Login-Tests. notes-e2e nutzt weiter den Issuer des
   dev-stack, damit notes-api die Tokens annimmt. Eine Hintertür per Variable
   („Login überspringen“) gibt es bewusst nicht, sie würde mit der gepackten App ausgeliefert.

## Risks / Trade-offs

- [Pflicht-Login sperrt bei kaputtem Keycloak die ganze App, auch lokale Werkzeuge] →
  Mit gespeicherter Anmeldung startet die App offline. Gesperrt ist nur der allererste Login
  und der nach einem Abmelden. Akzeptiert, so gewünscht.
- [Build-Standard für den Issuer weicht von „App liest nur die Prozessumgebung“ ab] → Nur ein
  Wert, nur im Main-Build, dokumentiert in CLAUDE.md. Die Laufzeit-Variable hat Vorrang.
- [Token mit mehreren Audiences ist breiter als nötig] → Beide APIs gehören demselben Benutzer
  und prüfen zusätzlich die Gruppe. Akzeptiert.
- [Avatar in der Konsole als Overlay kann Uhr/Status überdecken, je nach Fensterbreite] →
  Container-Query-Prüfung in schmalen Fenstern; Screenshots in beiden Dichten.
- [Bestehende Web-Tests mounten ohne Anmeldung] → Die Mock-Bridge in
  `src/renderer/__tests__/helpers.ts` meldet standardmäßig `signedIn`.

## Migration Plan

1. Keycloak lokal: Client `tricorder` im Realm von `../notes-api` um die Scopes
   `profile`/`email` ergänzen (`pnpm kc:reset` dort).
2. Ausliefern: Beim ersten Start fragt die App einmal nach der Anmeldung; der alte notes-Login
   verfällt.
3. Produktiv (mit Patricks OK, Admin-UI): Scopes am Client `tricorder` prüfen, Standard-Issuer
   in `.env.prod` eintragen und neu bauen.

Rollback: vorherige Version installieren; notes meldet sich dann wieder selbst an.
