# Tasks: Tricorder heißt LUNA Desktop

## 1. Sichtbarer Name

- [x] 1.1 `app.title`, `tray.*`, `startup.*` und alle weiteren Vorkommen von „Tricorder“ in
      `src/renderer/locales/{de,en}.json` und in den Dienst-Locales (`notes/locales`:
      `loginFailed`) auf „LUNA Desktop“ ändern; prüfen mit `grep -ri tricorder src/**/locales`
      (leer) und dem Locale-Paritätstest.
- [x] 1.2 `<title>` in `src/renderer/index.html` und die Login-Abschlussseite in
      `src/services/notes/main.ts` umstellen; prüfen mit `pnpm test` (`App.spec.ts`,
      notes-Runtime-Test) und dem angepassten Titel-Check in `e2e/smoke.spec.ts`.

## 2. Paketidentität

- [x] 2.1 `package.json`: `name: luna-desktop`, `productName: LUNA Desktop`,
      `desktopName: luna-desktop.desktop`, Version 1.1.0; `electron-builder.yml`: `appId`,
      `productName`, `executableName`, `artifactName` mit `LUNA-Desktop-…`; prüfen mit
      `pnpm build:all`: Dateinamen unter `release/1.1.0/` stimmen.
- [x] 2.2 Gebaute macOS-App prüfen: `defaults read "release/1.1.0/mac-arm64/LUNA Desktop.app/Contents/Info" CFBundleIdentifier`
      liefert `de.kuckelsberg.luna.desktop`.

## 3. Datenordner und Übernahme

- [x] 3.1 `DEV_USER_DATA_NAME` auf „LUNA Desktop Dev“; reine Funktionen für die alten
      Kandidaten-Ordner und die Übernahme von `settings.json` in `src/main/paths.ts`; Tests in
      `src/main/__tests__/pure.spec.ts`: übernimmt einmal, überschreibt nie, nichts bei gesetzter
      Variable, Reihenfolge `Tricorder` vor `tricorder`, fehlender alter Ordner ohne Fehler.
- [x] 3.2 Übernahme in `src/main/index.ts` vor dem `SettingsStore` aufrufen und ins Log
      schreiben; prüfen mit `pnpm dev` (mit Timeout) gegen einen Temp-`appData`-Aufbau: Theme
      aus der alten Datei ist aktiv.
- [x] 3.3 Linux-Autostart: Name `luna-desktop`, alte `tricorder.desktop` bei der Übernahme
      entfernen (nur wenn `Exec=` auf den Tricorder zeigt); Tests in
      `src/main/__tests__/autostart-linux.spec.ts`.

## 4. Doku

- [x] 4.1 README, CLAUDE.md (Kopf, Befehle, Dateinamen), `docs/plan.md`, `docs/plan-builds.md`
      auf den neuen Namen bringen, in `docs/plan-builds.md` den Migrationsablauf aus design.md
      aufnehmen; prüfen: `grep -rn "Tricorder" README.md CLAUDE.md docs/plan-builds.md` zeigt
      nur noch bewusste Verweise auf den alten Namen.

## 5. Gesamtprüfung

- [x] 5.1 `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm test:e2e` grün.
- [x] 5.2 Screenshots von START in Konsole und Portal (CDP) zeigen „LUNA DESKTOP“ /
      „LUNA Desktop“ im Rahmen.

## Workflow follow-up

- Migrationsablauf auf dem Mac mit Patrick durchgehen (alter Autostart aus, neue App, alte
  deinstallieren).
- Change nach Review archivieren.
