# Proposal: Tricorder heißt LUNA Desktop

## Why

Der Tricorder wird Patricks „Betriebssystem für die eigenen Computer“: Er ist der eine
Desktop-Client, über den lokale Werkzeuge, Luna-Home-Dienste und künftig alle eigenen Daten
laufen. Der Name „Tricorder“ beschreibt ein Messgerät, nicht diese Rolle. Der neue Name
**LUNA Desktop** stellt die App neben Luna Home und das Portal. Die Umbenennung kommt vor dem
Login und dem logbuch-Abgleich, damit Keycloak, Installer und Dokumentation nur einmal
umgestellt werden.

## What Changes

- Sichtbarer Name überall „LUNA Desktop“ (Konsole in Versalien „LUNA DESKTOP“): Fenstertitel,
  Rahmen-Titel, Tray-Tooltip und Tray-Menü, Dock/Taskleiste, Fehlerdialog beim Start, Seite im
  Browser nach dem Login-Redirect, Mitteilungen, README und CLAUDE.md.
- **BREAKING** Paketidentität: `productName` „LUNA Desktop“, Paketname `luna-desktop`, `appId`
  `de.kuckelsberg.luna.desktop`, Linux `executableName`/`desktopName` `luna-desktop`,
  Installer-Dateien `LUNA-Desktop-<version>…`. Die neue App installiert sich **neben** einen
  vorhandenen Tricorder, sie ersetzt ihn nicht automatisch.
- **BREAKING** Der userData-Ordner wechselt (Standard der gepackten App „LUNA Desktop“, im
  Dev-Lauf „LUNA Desktop Dev“). Beim ersten Start übernimmt die App einmalig `settings.json` aus
  dem alten Tricorder-Ordner. Gespeicherte Logins (`secrets.json`) werden nicht übernommen: Sie
  sind an den alten App-Namen im Schlüsselbund gebunden, man meldet sich einmal neu an.
- Linux-Autostart heißt künftig `luna-desktop.desktop`; eine alte, von der App selbst
  geschriebene `tricorder.desktop` wird beim Übernehmen entfernt.
- Bleibt unverändert (Interna): die Bridge `window.tricorder`, die Variable
  `TRICORDER_USER_DATA`, die Argumente `--tricorder-locale=`, die Keycloak-Client-ID
  `tricorder` und die Dienst-IDs. Repo-Ordner und GitHub-Repo wurden nachträglich doch
  umbenannt (`luna-desktop`, 2026-12-11).

## Capabilities

### New Capabilities

- `app-identity`: Name, Paketidentität und Datenordner der Desktop-App sowie die einmalige
  Übernahme der Einstellungen aus einer früheren Identität.

### Modified Capabilities

(keine, es gibt noch keine Specs)

## Impact

- Code: `package.json`, `electron-builder.yml`, `src/main/paths.ts`, `src/main/index.ts`
  (userData, Autostart-Name), `src/main/autostart-linux.ts`, `src/main/i18n.ts`,
  `src/renderer/locales/*.json` (`app.title`, `tray.*`, `startup.*`),
  `src/services/notes/main.ts` und `locales` (Login-Seite), `src/renderer/index.html`.
- Tests: `pure.spec.ts` (Pfade), `autostart-linux.spec.ts`, e2e-Erwartungen am Titel.
- Doku: README, CLAUDE.md, `docs/plan.md`, `docs/plan-builds.md` (Dateinamen, Installation).
- Betrieb: Den Keycloak-Client `tricorder` behält seine ID; nur sein Anzeigename kann in der
  Admin-UI auf „LUNA Desktop“ geändert werden. Den alten Tricorder deinstalliert Patrick von
  Hand (Ablauf in design.md).
