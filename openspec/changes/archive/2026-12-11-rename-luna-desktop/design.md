# Design: Tricorder heißt LUNA Desktop

## Context

- Heute: `package.json` `name: tricorder` ohne `productName`, `electron-builder.yml` mit
  `appId: de.kuckelsberg.luna.tricorder`, `productName: Tricorder`, `executableName: tricorder`,
  `desktopName: tricorder.desktop`. Version 1.0.1.
- userData: Electron leitet den Standardordner aus dem App-Namen ab. Auf Patricks Mac gibt es
  `~/Library/Application Support/tricorder` bzw. `Tricorder` (APFS unterscheidet die
  Schreibweise meist nicht) und `Tricorder Dev` (`DEV_USER_DATA_NAME` in `src/main/paths.ts`).
- `secrets.json` ist mit `safeStorage` verschlüsselt. Unter macOS hängt der Schlüssel an einem
  Schlüsselbund-Eintrag „<App-Name> Safe Storage“, unter Linux am Keyring-Eintrag der App. Nach
  einem Namenswechsel kann die neue App die alten Secrets nicht mehr entschlüsseln.
- Sichtbare Texte kommen aus `src/renderer/locales/*.json` (`app.title`, `tray.*`, `startup.*`),
  Main nutzt sie über `src/main/i18n.ts`.

## Goals / Non-Goals

**Goals:**

- Ein Name an allen sichtbaren Stellen und in der Paketidentität.
- Der Umstieg verliert keine Einstellungen (Theme, Autostart, Dienst-Einstellungen wie
  `dbPath`, `serverUrl`, gemeldete Erinnerungen).

**Non-Goals:**

- Interne Bezeichner umbenennen (`window.tricorder`, `TRICORDER_USER_DATA`,
  `--tricorder-locale=`, Logger-Namen, Keycloak-Client-ID). Repo-Ordner und GitHub-Repo
  wurden nachträglich doch umbenannt (`luna-desktop`, 2026-12-11).
- Den alten Tricorder automatisch deinstallieren oder seinen Autostart unter macOS/Windows
  abschalten.
- Ein neues Logo. Das App-Icon bleibt; Dateinamen unter `assets/logo/` bleiben.

## Decisions

1. **`productName` auch in `package.json`.** Dann leitet Electron im Dev-Lauf und in der
   gepackten App denselben Namen ab, und der Standard-userData-Ordner heißt in beiden Fällen
   „LUNA Desktop“. Alternativ nur `electron-builder.yml`: Dann hinge der Ordner davon ab, ob der
   Builder den Namen ins gepackte `package.json` schreibt. Das ist schwerer zu prüfen.
2. **Übernahme als eigene, reine Funktion** in `src/main/paths.ts` (z. B.
   `legacyUserDataCandidates()` plus `adoptLegacySettings()`), aufgerufen in `start()` direkt
   nach `app.setPath('userData', …)` und vor dem `SettingsStore`. Sie läuft nur, wenn weder
   Variable noch Argument einen Ordner vorgeben. Sie kopiert nur `settings.json` per
   `copyFileSync` mit `COPYFILE_EXCL`, damit eine schon vorhandene neue Datei nie überschrieben
   wird. Die Kandidaten sind `<appData>/Tricorder` und `<appData>/tricorder` (gepackt) bzw.
   `<appData>/Tricorder Dev` (Dev); der erste vorhandene gewinnt. Die Prüfung einer kaputten
   Datei bleibt beim `SettingsStore`, der sie wie bisher beiseitelegt.
3. **Keine Secrets übernehmen.** Entschlüsseln geht nach dem Namenswechsel nicht (siehe
   Context), und ein Login ist mit `app-login-avatar` ohnehin einmal neu nötig. Alternativ
   könnte man die Secrets vor dem Umstieg im alten Tricorder exportieren. Das lohnt sich für
   einen Refresh-Token nicht.
4. **Linux-Autostart:** `xdgLoginItems({ name: 'luna-desktop', … })`. Die Übernahme löscht
   `tricorder.desktop` nur, wenn deren `Exec=` auf einen Pfad mit `tricorder` zeigt, damit keine
   fremde Datei verschwindet. Danach setzt `applyLoginItem` den neuen Eintrag aus der
   übernommenen Einstellung.
5. **Versionssprung auf 1.1.0.** Neue Identität, keine Breaking Changes an Daten: Minor statt
   Major.

## Risks / Trade-offs

- [Alter Tricorder startet weiter per Autostart (macOS/Windows)] → Im Migrationsablauf schaltet
  Patrick zuerst im alten Tricorder auf START den Autostart aus und deinstalliert ihn dann.
  Unter macOS ignoriert der Login-Item-Dienst eine gelöschte App.
- [Zwei Apps parallel greifen auf dieselbe logbuch-DB zu] → unkritisch: `busy_timeout` und das
  CLI schreiben ohnehin parallel. Der Ablauf empfiehlt trotzdem, den Tricorder zu beenden.
- [Übernahme aus dem falschen Ordner, wenn `tricorder` und `Tricorder` auf einem Dateisystem mit
  Groß-/Kleinschreibung beide existieren] → `Tricorder` zuerst prüfen, das ist der Name der
  gepackten App 1.0.x. Ein Test deckt die Reihenfolge ab.
- [Leute suchen „Tricorder“ im Launcher] → keine Abhilfe nötig, die App hat nur einen Nutzer.

## Migration Plan

1. Im alten Tricorder auf START den Autostart ausschalten und die App beenden.
2. LUNA Desktop installieren und starten: Einstellungen werden übernommen, einmal neu anmelden
   (spätestens mit `app-login-avatar`).
3. Tricorder deinstallieren (macOS: App löschen; Windows: über „Apps“; Linux:
   `apt remove tricorder`). Den alten userData-Ordner kann Patrick danach von Hand löschen.
4. Keycloak-Admin-UI: Anzeigename des Clients `tricorder` auf „LUNA Desktop“ setzen (optional).

Rollback: den alten Tricorder-Installer erneut installieren. Seine Daten liegen unverändert im
alten Ordner.
