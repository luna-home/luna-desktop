# Tasks: Anmeldung für die ganze App, Avatar mit Kontextmenü

## 1. Umgebung und Einstellung

- [x] 1.1 `LUNA_AUTH_ISSUER` in `src/main/app-env.ts` (http(s)-URL mit Pfad, leer = nicht
      gesetzt), `src/main/env.d.ts`, alle `.env.*.example` (lokal: Realm des lokalen Keycloak)
      und die Liste in CLAUDE.md; Tests in `src/main/__tests__/pure.spec.ts` (gültig, leer,
      ohne Schema, mit Abschluss-Slash).
- [x] 1.2 `settings.app.authIssuer` (optional) in `src/main/app-settings.ts`; Build-Standard per
      `define` im Main-Build von `electron.vite.config.mts`; prüfen mit einem Test für die
      Vorrangregel env > Einstellung > Standard.

## 2. Auth im Main-Prozess

- [x] 2.1 `src/services/notes/main/oidc.ts` nach `src/main/auth/oidc.ts` verschieben (Tests
      mitnehmen), Scope `openid profile email offline_access`, Benutzerangaben aus dem
      ID-Token lesen; `pnpm test` grün.
- [x] 2.2 `src/main/auth/session.ts`: Zustand, Login, Refresh (einmal gleichzeitig), Abmelden mit
      `endSession`, Speichern in `SecretStore` (Abschnitt `app`), Offline-Start mit
      gespeichertem Benutzer, `invalid_grant` → `signedOut` mit Grund `expired`; Node-Tests mit
      Fake-Fetch für jedes Szenario aus `specs/app-auth`.
- [x] 2.3 IPC `host:auth:*` in `src/shared/ipc.ts`, Handler in `src/main/auth/ipc.ts` (nur
      vertrauenswürdige Absender), Verdrahtung in `src/main/index.ts`; Test im Stil der
      bestehenden Host-Tests.
- [x] 2.4 `ServiceContext.auth` in `src/shared/define-service.ts` und `ServiceHost`; Tests:
      `accessToken()` ohne Anmeldung wirft, `onChange` meldet an/ab.

## 3. Preload und Renderer-Kern

- [x] 3.1 `window.tricorder.auth` in `src/shared/api.ts` und `src/preload/index.ts` (zod-frei);
      `src/preload/index.spec.ts` erweitern.
- [x] 3.2 Store `src/renderer/platform/auth.ts` (Zustand, Login, Logout, Ereignis), Mock-Bridge
      in `src/renderer/__tests__/helpers.ts` standardmäßig angemeldet; Web-Tests für den Store.
- [x] 3.3 `LoginView.vue` (ANMELDEN, Gründe, Yellow Alert „ANMELDESERVER FEHLT“ mit Feld,
      Hinweis ohne Schlüsselbund), Sperre in `App.vue` (Rahmen ohne Rail, Zielroute merken),
      Logout verwirft den Query-Cache; Texte in de/en; Web-Tests für jeden Zustand.

## 4. Avatar und Menü

- [x] 4.1 `AccountAvatar.vue` und `AccountMenu.vue` unter `src/renderer/components/` (Initialen,
      Tastatur, Escape, Klick außerhalb, Fokus zurück, Theme-Wahl, ABMELDEN, Fehler beim
      Speichern); Web-Tests für jedes Szenario aus `specs/account-menu`.
- [x] 4.2 Portal: Slot `account` in `PortalShell.vue`; Konsole: Overlay in `App.vue` mit
      `no-drag`; DESIGN-Reihe aus `HomeView.vue` entfernen; prüfen mit Screenshots per CDP in
      Konsole und Portal, Dichte touch und desk, breites und schmales Fenster.

## 5. notes auf die App-Anmeldung umstellen

- [x] 5.1 `login`/`logout`/Auth-Config aus `src/services/notes/contract.ts` und
      `main/runtime.ts` entfernen, `ctx.auth` nutzen, Grund `tokenRejected`, alte Secrets
      `refreshToken@*` einmal löschen; `runtime.spec.ts` angepasst und grün.
- [x] 5.2 `SetupNotice.vue` ohne ANMELDEN, Locales bereinigen; `views.spec.ts` grün.
- [x] 5.3 Vertragstest `api-contract.spec.ts` gegen den dev-stack mit App-Token grün.

## 6. e2e

- [x] 6.1 `e2e/test-issuer.ts` und `launchApp({ signedIn })` in `e2e/app.ts`; alle bestehenden
      e2e-Specs melden sich automatisch an und laufen grün ohne `../notes-api`.
- [x] 6.2 Neues `e2e/auth.spec.ts`: Anmeldebildschirm beim ersten Start → Anmelden → START mit
      Avatar → Neustart bleibt angemeldet → Theme im Menü wechseln → Abmelden → Neustart zeigt
      den Anmeldebildschirm; dazu `invalid_grant` → „ANMELDUNG ABGELAUFEN“.
- [x] 6.3 `e2e/notes.spec.ts`, `e2e/notes-keycloak.spec.ts` und `e2e/theme.spec.ts` auf
      App-Login und Theme im Avatar-Menü umstellen; mit laufendem lokalem Keycloak grün.

## 7. Doku und Abschluss

- [x] 7.1 CLAUDE.md: Laufzeit (Auth), Dienst-Vertrag (`ctx.auth`, IPC, Preload), Themes (Wahl im
      Avatar-Menü), Tests (Test-Issuer); `docs/plan-notes.md` mit Verweis auf diesen Change;
      Realm in `../notes-api/keycloak/` um `profile`/`email` am Client ergänzen (eigener Commit
      dort).
      *Umsetzung:* Realm unverändert. Der Client `tricorder` legt keine eigenen Scopes fest, so
      gibt Keycloak ihm `profile` und `email` als Standard; `e2e/notes-keycloak.spec.ts` prüft
      Initialen und E-Mail aus dem echten lokalen Keycloak.
- [x] 7.2 `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm test:e2e` grün.

## Workflow follow-up

- Mit Patricks OK: Client `tricorder` in der produktiven Keycloak-Admin-UI prüfen,
  Standard-Issuer in `.env.prod` setzen, bauen, auf Mac und PC anmelden.
- `header-end`-Slot für `LcPanel` als Beitrag an luna-design-system.
- Change nach Review archivieren.
