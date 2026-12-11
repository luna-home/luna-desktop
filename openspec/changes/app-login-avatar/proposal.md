# Proposal: Anmeldung für die ganze App, Avatar mit Kontextmenü

## Why

LUNA Desktop wird der persönliche Zugang zu allen eigenen Daten: Notizen liegen schon auf dem
Server, das logbuch folgt (`logbuch-server-sync`). Bisher meldet sich nur der Dienst notes
selbst an; jeder weitere Server-Dienst bräuchte einen eigenen Login. Eine einzige Anmeldung für
die App macht klar, wessen Daten man sieht, und gibt allen Diensten dieselbe Identität.

## What Changes

- **BREAKING** Die Anmeldung ist **Pflicht**: Ohne gültige Anmeldung zeigt die App nur einen
  Anmeldebildschirm (Rahmen ohne Rail und ohne Dienste). Die Anmeldung läuft wie bisher bei notes
  über Keycloak im System-Browser (PKCE, Loopback), nur jetzt im App-Kern.
- Die App bleibt angemeldet über Neustarts (Refresh-Token verschlüsselt in `secrets.json`) und
  startet mit vorhandener Anmeldung auch ohne Netz. Ohne OS-Verschlüsselung (Linux ohne
  Schlüsselbund) gilt die Anmeldung bis zum Beenden.
- Oben rechts im Rahmen steht ein **Avatar** (Initialen des angemeldeten Benutzers), in Konsole
  und Portal. Er öffnet ein **Kontextmenü** mit Name und E-Mail, der Theme-Wahl
  (Konsole/Portal) und ABMELDEN.
- **BREAKING** Die Theme-Wahl zieht von START (Chip-Reihe DESIGN) in das Avatar-Menü um.
- Dienste bekommen die Anmeldung über den Dienst-Kontext (`ctx.auth`: Benutzer, Access-Token,
  Änderungen). **BREAKING** notes verliert seinen eigenen Login: Die Methoden `login`/`logout`
  und der Grund `loginRequired` entfallen, notes nutzt das Token der App.
- Neue Umgebungsvariable `LUNA_AUTH_ISSUER` (Keycloak-Realm) und Einstellung
  `settings.app.authIssuer`. Die gepackte App bringt einen beim Bauen gesetzten Standard mit.
- Weicht von `docs/plan-notes.md` (Login je Dienst) ab, auf Patricks Wunsch (2026-12-04).

## Capabilities

### New Capabilities

- `app-auth`: Pflicht-Anmeldung der App, Sitzung über Neustarts, Abmelden, Ablauf und
  Fehlerfälle, Weitergabe der Identität an die Dienste.
- `account-menu`: Avatar oben rechts und sein Kontextmenü (Benutzer, Theme-Wahl, Abmelden) in
  beiden Themes.

### Modified Capabilities

(keine, es gibt noch keine Specs)

## Impact

- Main: neues Modul `src/main/auth/` (OIDC aus `src/services/notes/main/oidc.ts` hierher
  verschoben), `src/main/index.ts`, `src/main/app-env.ts`, `src/main/env.d.ts`,
  `src/main/app-settings.ts`, `src/main/service-host.ts` (`ctx.auth`).
- Geteilter Vertrag: `src/shared/define-service.ts` (`ServiceContext.auth`), `src/shared/ipc.ts`
  (`host:auth:*`), `src/shared/api.ts`, `src/preload/index.ts` (`window.tricorder.auth`).
- Renderer: `App.vue`, `PortalShell.vue` (Slot für den Avatar), neue Komponenten `AccountAvatar`,
  `AccountMenu`, `LoginView`, Store `platform/auth.ts`, `HomeView.vue` ohne DESIGN-Reihe,
  Locales.
- notes: `contract.ts`, `main/runtime.ts`, `ui/components/SetupNotice.vue`, Tests,
  `e2e/notes*.spec.ts`.
- Tests: Alle e2e-Läufe brauchen jetzt eine Anmeldung. Dafür kommt ein kleiner Test-Issuer nach
  `e2e/`, damit die e2e-Tests ohne `../notes-api` laufen.
- Umgebung: `.env.*.example`, CLAUDE.md (Variablen, Laufzeit, Dienst-Vertrag, Tests).
- Keycloak: Der Client `tricorder` braucht die Scopes `profile` und `email` (Name und E-Mail
  im Menü). Audience-Mapper für weitere APIs folgen mit `logbuch-server-sync`.
