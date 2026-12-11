# Plan: Builds für Linux, Windows und macOS

Stand 2026-12-04. Entscheidungen von Patrick:

- Linux: **`.deb` für x64 und arm64** (kein AppImage, kein rpm).
- Gebaut wird **lokal auf dem Mac**, kein CI.
- Der Dienst `ports` bekommt Linux-Unterstützung über `ss`.
- macOS bleibt `.dmg` arm64 (ad-hoc signiert), Windows bleibt NSIS x64 (unsigniert).

## Ausgangslage

`electron-builder.yml` kennt nur `mac` und `win`, `package.json` nur `build:mac` und `build:win`.
Die App selbst ist weitgehend plattformneutral. Unter Linux fehlen aber noch drei Dinge:

| Stelle                             | Linux heute                                                                 |
| ---------------------------------- | --------------------------------------------------------------------------- |
| Autostart (`app-settings.ts`)      | `app.setLoginItemSettings` geht unter Linux nicht, `applyLoginItem` wirft   |
| Dienst `ports` (`scan.ts`)         | `isSupported` ist nur bei darwin/win32 wahr, also Yellow Alert „nicht unterstützt“ |
| Secrets (`safeStorage`)            | ohne Schlüsselbund nimmt Electron `basic_text` (Klartext mit festem Schlüssel) |
| Fenster-Icon (`window.ts`)         | ohne `icon` zeigen manche Window-Manager kein Icon                          |

## Schritte

### 1. Paketierung

- `electron-builder.yml` bekommt einen Block `linux`: Ziel `deb`, `arch: [x64, arm64]`,
  `category: Development`, `synopsis`, `maintainer`, `executableName: tricorder` (seit 1.1.0
  `luna-desktop`), dazu `deb.artifactName: ${productName}-${version}-${arch}.${ext}` (seit 1.1.0
  `LUNA-Desktop-${version}-${arch}.${ext}`). Als `deb.recommends` kommt
  `libayatana-appindicator3-1` dazu (ohne AppIndicator gibt es unter GNOME kein Tray-Icon).
- In `package.json` kommen `build:linux` (`electron-vite build && electron-builder --linux`) und
  `build:all` dazu. `build:all` baut einmal und ruft dann `electron-builder --mac --win --linux` auf.
- `electron-builder` verlangt für `.deb` einen Maintainer mit E-Mail:
  `linux.maintainer: Patrick Kuckelsberg <patrick@kuckelsberg.de>` (nicht in `author`).
- Ein `.deb` auf macOS braucht `fpm`, das `electron-builder` selbst lädt. **Ergebnis:** Das
  klappt direkt auf dem Mac, Docker ist dafür nicht nötig.
- **Nachgetragen beim Smoke-Test:** `deb.depends` = Standardliste von electron-builder plus
  `libasound2`. Ohne die Bibliothek startet Electron auf einem minimalen Debian nicht.
  `desktopName` in `package.json` plus `linux.syncDesktopName` setzen WM_CLASS, damit der
  Desktop das Fenster dem Starter-Eintrag zuordnet. Die Pakete heißen
  `LUNA-Desktop-<version>-amd64.deb` und `-arm64.deb` (bis 1.0.x `Tricorder-…`).

### 2. Autostart unter Linux

- `LoginItems` bekommt unter Linux eine eigene Umsetzung (eigene Datei, z. B. `src/main/autostart-linux.ts`)
  nach XDG: `~/.config/autostart/luna-desktop.desktop` (bis 1.0.x `tricorder.desktop`; `$XDG_CONFIG_HOME`, sonst
  `~/.config`) mit `Exec=<process.execPath>`, `X-GNOME-Autostart-enabled=true`. `get()` liest, ob
  die Datei da ist, `set()` schreibt die Datei oder löscht sie. `applyLoginItem` bleibt unverändert.
- Tests: Node-Test gegen einen Temp-Ordner als `XDG_CONFIG_HOME`.

### 3. Dienst `ports` unter Linux

- Neu: `src/services/ports/main/linux.ts` mit `parseSs(text)`. Eingabe ist die Ausgabe von
  `ss -H -lntup` (TCP LISTEN plus gebundene UDP-Sockets). Daraus kommen Adresse (`*`, `[::]`,
  `[::ffff:…]`, `%iface`), Port und `users:(("name",pid=N,fd=M),…)`.
- Ohne root zeigt `ss` Prozesse nur für eigene Sockets. Bei fremden Sockets sind `pid` und
  `process` deshalb `null`. Das Schema erlaubt das schon.
- Pfad und Benutzer liefert `ps -o pid=,user=,comm= -p …`, wie auf dem Mac (`parsePs` wird
  mitbenutzt). Den vollen Pfad hole ich über `readlink /proc/<pid>/exe`, solange der
  Prozess uns gehört.
- `isSupported` und `scanPorts` nehmen `linux` auf. `DOCKER_CLI.linux` sucht in
  `/usr/bin/docker`, `/usr/local/bin/docker` und `/snap/bin/docker`.
- Der Kommentar im Vertrag (`path`/`user`: „macOS“) wird angepasst. `docs/plan-ports.md` und
  die CLAUDE.md nennen Linux.
- Tests: Parser-Tests mit echten `ss`-Ausgaben, aufgenommen in einem Debian-Container (x64 und
  arm64, IPv4/IPv6, mit und ohne `users:`).

### 4. Secrets und Fenster-Icon

- `secret-store`: Meldet `safeStorage.getSelectedStorageBackend()` unter Linux `basic_text`,
  gilt die sichere Ablage als **nicht verfügbar**. Das einzige Secret ist das Refresh-Token von
  `notes`. Ohne sichere Ablage behält `notes` es schon heute nur im Speicher
  (`runtime.ts`, `keepTokens`). Der Dienst läuft also weiter, man meldet sich nur nach jedem
  Neustart der App neu an. Ein Token landet so nie im Klartext auf der Platte.
- `window.ts`: Unter Linux bekommt das Fenster `icon: appIcon`, damit Taskleiste und Alt+Tab
  das App-Logo zeigen.

### 5. notes: Login 30 Tage, beendbar über Keycloak

`notes-api` fordert schon `openid offline_access` an. Die App hält also ein Offline-Token,
das unabhängig von der Browser-Session in Keycloak (30 min / 10 h) gilt. Ein beendetes Token
(`invalid_grant`) führt schon heute zurück zum Login (`runtime.ts`).

- `../notes-api/keycloak/kuckelsberg-realm.json`: `offlineSessionIdleTimeout: 2592000`,
  `offlineSessionMaxLifespanEnabled: true`, `offlineSessionMaxLifespan: 2592000`. Ergebnis:
  spätestens alle 30 Tage ein neuer Login, auch bei täglicher Nutzung. Die Doku von `notes-api`
  nennt die Werte für das produktive Keycloak.
- Beenden lässt sich die Session in der Admin-Konsole (Users → Sessions, Typ „Offline“, oder
  Clients → `tricorder` → Sessions) oder in der Account-Konsole (Applications → Remove access).
- `e2e/notes-keycloak.spec.ts`: einloggen, die Offline-Session über die Admin-REST-API beenden,
  dann muss die App den Login zeigen. Die Laufzeit der Session wird gegen das laufende
  Keycloak geprüft.

### 6. Doku

CLAUDE.md: Befehle `build:linux`/`build:all`, Linux-Hinweise (AppIndicator, `ports` über `ss`,
ohne Schlüsselbund hält `notes` den Login nur bis zum Beenden). `docs/plan.md` bekommt einen Verweis auf diesen Plan.

## Verifikation

1. `pnpm type-check`, `pnpm lint`, `pnpm test` (neue Tests für Autostart, `ss`-Parser, Secrets).
2. `pnpm build:all`: Ergebnis sind vier Artefakte unter `release/<version>/`
   (`.dmg` arm64, `Setup.exe` x64, `.deb` x64 und arm64).
3. Smoke-Test des `.deb` in Docker (`debian:bookworm`, arm64 nativ, x64 über Emulation):
   `apt install ./LUNA-Desktop-….deb` löst die Abhängigkeiten auf. Dann startet `xvfb-run luna-desktop`
   mit Temp-`TRICORDER_USER_DATA` und Temp-`LOGBUCH_DB`. Im Log `tricorder.log` müssen alle
   Dienste starten, `ports` muss `online` werden. Das Paket wird danach wieder entfernt.
4. Windows und den echten Linux-Desktop (Tray, Autostart nach dem Login) kann ich von hier
   nicht prüfen. Die bleiben für dich auf echter Hardware oder einer VM.

## Umstieg vom Tricorder auf LUNA Desktop (ab 1.1.0)

Mit 1.1.0 ändern sich Name und Paketidentität (`appId` `de.kuckelsberg.luna.desktop`, Paket
`luna-desktop`, Dateien `LUNA-Desktop-…`). Die neue App installiert sich **neben** einen alten
Tricorder. Ablauf je Rechner:

1. Im alten Tricorder auf START den Autostart ausschalten und die App beenden. Unter Linux
   entfernt LUNA Desktop eine von der App geschriebene `tricorder.desktop` selbst. Unter macOS
   und Windows geht das nicht, deshalb dieser Schritt.
2. LUNA Desktop installieren und starten. Beim ersten Start übernimmt die App einmalig
   `settings.json` aus dem Tricorder-Ordner (Theme, Autostart, Dienst-Einstellungen).
   Gespeicherte Logins kommen nicht mit, weil sie an den alten App-Namen im Schlüsselbund
   gebunden sind. Bei notes meldet man sich also einmal neu an.
3. Den Tricorder deinstallieren (macOS: `Tricorder.app` löschen; Windows: „Apps“; Linux:
   `sudo apt remove tricorder`). Den alten userData-Ordner kann man danach von Hand löschen.
4. Optional: in der Keycloak-Admin-UI den Anzeigenamen des Clients `tricorder` auf
   „LUNA Desktop“ setzen. Die Client-ID bleibt.

Rollback: den alten Tricorder-Installer wieder installieren; seine Daten liegen unverändert im
alten Ordner.

## Nicht Teil dieses Plans

CI, Code-Signing/Notarisierung, AppImage/rpm, weitere Architekturen für Mac/Windows,
Auto-Update.
