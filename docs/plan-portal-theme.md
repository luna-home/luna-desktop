# Plan: Portal-Design als zweites Theme im Tricorder

## Kontext

Der Tricorder soll neben Luna Console (LCARS) den Look von `luna-portal` (kuckelsberg.de)
bekommen: Sternenhintergrund, Mond, Glas-Karten, Verlaufs-Buttons, Orbitron/Space Grotesk,
leuchtende Status-Punkte. Entschieden:

- **Zweites Theme, umschaltbar.** Luna Console bleibt, **Standard bleibt Konsole**.
- **Quelle:** Kopie aus `../luna-portal` (Tokens aus `src/index.css`, Komponentenlook aus
  `src/components/*.tsx`, Mond aus `public/moon.svg`), Fonts selbst gehostet, kein Google-Abruf.
- **Schalter:** eine Chip-Reihe auf START (`DESIGN: KONSOLE / PORTAL`), gespeichert als
  `settings.app.theme`. Kein Tray-Eintrag, kein neuer IPC-Kanal.

Erster Schritt der Umsetzung: diesen Plan nach `docs/plan-portal-theme.md` kopieren (Regel:
Pläne gehören ins Projekt).

## Grundidee

Das Theme hängt als `data-theme="console|portal"` an `<html>`. Views und Dienste bleiben
unverändert und nutzen weiter `Lc*`-Komponenten und `.lc-*`-Klassen. Das Portal-Theme
überschreibt deren Aussehen per CSS unter `:root[data-theme='portal']`. Nur der Rahmen wird
getauscht, weil Elbows und Rail keine Entsprechung im Portal haben: `App.vue` rendert
`LcPanel` oder eine neue `PortalShell`. `design/luna-console/` bleibt unberührt (Regel:
„nicht von Hand ändern“).

Begründung: Rund 50 `LcChip`, 24 `LcPageHead` und 16 `LcField` sind über 16 Dienst-Views
verteilt. Ein CSS-Theme auf den vorhandenen Klassen braucht keine zweite Komponentenwelt und
lässt jeden künftigen Dienst automatisch beide Themes können.

## Schritte

### 1. Einstellung `theme` (Main, Shared)

- `src/shared/api.ts`: `AppSettings` um `theme: 'console' | 'portal'` erweitern. Typ und Werte
  als `THEMES` in einem zod-freien Modul `src/shared/theme.ts`, analog `src/shared/locale.ts`.
- `src/main/app-settings.ts`: `theme: z.enum(THEMES).default('console')` im
  `appSettingsSchema`. `ValidatedSection` übernimmt Patchen und Validieren; den Rest des Codes
  betrifft die neue Einstellung nicht.
- `settings.app.set` nimmt künftig `Partial<AppSettings>` statt nur `{ autostart }` an
  (`src/shared/api.ts`, Preload prüfen).
- Tests: `src/main/__tests__/stores.spec.ts` (Standard `console`, ungültiger Wert →
  `invalid-input`), `src/preload/index.spec.ts`, falls sich die Signatur ändert.

### 2. Theme im Renderer anwenden

- Neu: `src/renderer/platform/theme.ts`, ein Pinia-Setup-Store `useThemeStore`:
  - `load()` liest beim Start `settings.app.get()`, `set(theme)` schreibt `settings.app.set`
    und setzt `document.documentElement.dataset.theme`.
- `src/renderer/main.ts`: Vor `app.mount` wird das Theme geladen, damit beim Start nicht kurz
  die Konsole aufblitzt. Ohne Bridge oder bei einem Fehler gilt `console`.
  `additionalArguments` (wie bei der Locale) ist absichtlich nicht vorgesehen: Der Wert wäre nach
  einem Theme-Wechsel und einem Reload veraltet.
- Fenster-`backgroundColor` bleibt schwarz, `#04050a` ist davon praktisch nicht zu
  unterscheiden.

### 3. Portal-Design als Kopie

- Neuer Ordner `src/renderer/design/luna-portal/` mit `README.md` (Herkunft:
  luna-portal-Commit `b69dc94`, wie man nachzieht), `tokens.css` (Farben, Fonts, Animationen
  `lunaFloat`, `lunaPulse` und `lunaDrift` aus `luna-portal/src/index.css`) und `moon.svg`.
- Fonts: `@fontsource-variable/orbitron` und `@fontsource-variable/space-grotesk` installieren
  (gleiches Muster wie `@fontsource/antonio`) und in `main.ts` importieren.

### 4. Rahmen: `PortalShell`

- Neu: `src/renderer/components/PortalShell.vue` mit derselben Prop-Schnittstelle wie `LcPanel`
  (`title`, `clock`, `date`, `online`, `statusLabel`, `mode`, `pages`, `currentPage`,
  `@navigate`). `App.vue` wählt per `<component :is>` und reicht die Props unverändert durch.
  - Sternenfeld als CSS-Hintergrund mit `lunaDrift`; bei `prefers-reduced-motion` steht es
    still.
  - Kopf als Glas-Pille (`backdrop-filter`) mit Mond, Titel, Navigation (START plus je Dienst
    eine Pille, die aktive hervorgehoben), Status-Punkt mit Label, Uhr und Datum.
  - macOS: Der Kopf ist der Drag-Bereich. Links bleibt Platz für die Ampel,
    `app-region: no-drag` liegt auf den Buttons.
  - Alarm (`mode` = `red-alert`/`yellow-alert`): Der Status-Punkt pulsiert rot oder gelb, die
    Navigation ist gesperrt wie in der Konsole. Den farbigen Glas-Rand mit Glow trägt der Hinweis
    (`LcNotice`), nicht die Inhaltsfläche: Beides zusammen ergab im ersten Entwurf einen
    doppelten Rahmen.
  - Inhalt: zentrierte Spalte mit maximaler Breite, die mit dem Fenster mitwächst (keine festen
    Bildschirmgrößen).

### 5. Komponenten im Portal-Look (CSS-Overrides)

Neu: `src/renderer/assets/portal.css`, importiert in `main.css` nach `density.css`. Alle Regeln
stehen unter `:root[data-theme='portal']`.

| Konsole                             | Portal                                                     |
| ----------------------------------- | ---------------------------------------------------------- |
| Grund schwarz                       | `#04050a` plus Sterne                                      |
| `.lc-text-orange` (Werte, Titel)    | `#EAF1FF`, Orbitron für Titel                              |
| `.lc-text-lavender` (Labels)        | `--color-luna-muted` `#8494b8`                             |
| `.lc-text-cream` (sekundär)         | `--color-luna-subtle` `#9fb0d0`                            |
| `--color-lcars-ink` (Text auf Form) | hell `#e6ecfa` (Formen werden Glas)                        |
| `.lc-bg-<farbe>` (Formen)           | Glas: Akzent mit 12 % Deckkraft als Fläche, 25 % als Rand  |
| `LcChip`, `.lc-chips`               | Glas-Pillen; Primärbefehl als Verlaufs-Pille Blau→Cyan     |
| `LcCommandTile`                     | Service-Karte (Radius 18, Hover hebt an)                   |
| `LcReadout`                         | Label klein (gesperrte Versalien), Wert in Orbitron        |
| `LcField`/`LcFieldArea`             | Glas-Eingabe, Fokus-Rand blau                              |
| `LcNotice` (rot/gelb)               | Glas-Karte mit rotem/gelbem Rand und Glow                  |
| armed (zwei Taps)                   | roter Glow statt roter Fläche, das Verhalten bleibt gleich |
| `text-transform: uppercase`         | aus, außer bei Labels/Kickern (`letter-spacing`)           |
| `--font-lcars`                      | Space Grotesk; Titel und Werte Orbitron                    |

- Akzentfarben für die `LcColor`-Namen der Dienste: `orange` → `#ff952e`, `mauve` → Violett,
  `peach` → Cyan `#38e1ff`, `lavender` → Blau `#2e7bff`. Die genauen Werte lege ich beim Bauen
  fest und trage sie ins README ein. Statusfarben (`online` `#00ff88`, warning `#ffb800`,
  offline `#ff4466`) stehen nur für Zustände.
- Größen kommen weiter aus den Dichte-Variablen (`--type-*`, `--space-*`); die Typo-Skala bleibt
  gleich, nur Schrift, Farbe und Form ändern sich.
- Dienst-Views mit eigenen farbigen Formen im scoped CSS (`NoteCard`, `NoteBoard`, `PinRow`,
  `PortsView`, `OpenTopicsView`, `HistoryView`, `CardFormView`, also die Stellen mit
  `var(--color-lcars-ink)` und direkten Farbvariablen) bekommen gezielte
  `:root[data-theme='portal'] .klasse`-Regeln im Scoped-CSS (ohne `:global`: Vue macht aus
  `:global(X) .y` nur `X`), wo das Mapping allein nicht reicht. Die
  Post-it-Farben der Notizkarten werden zu Glas-Karten mit farbigem Akzentrand.

### 6. Schalter auf START

- `src/renderer/views/HomeView.vue`: eine `.lc-chips`-Reihe mit `LcChip` KONSOLE / PORTAL
  (aktive gesetzt), Label `home.design`.
- Locales: `home.design`, `theme.console`, `theme.portal` in `de.json` **und** `en.json`.

### 7. Doku

- `CLAUDE.md`: Den Abschnitt „UI-Designsystem“ teilen in „gilt für beide Themes“ (Tokens/
  Dichte-Variablen, `Lc*` zuerst, Statusfarben nur für Zustände, Alarme mit Ursache und
  Abhilfe, zwei Taps), „Konsole“ (die heutigen LCARS-Regeln) und „Portal“ (Glas, Verläufe,
  Fonts, Mond, Sterne). Dazu die Regel: Eine neue Komponente oder View muss in beiden Themes
  geprüft werden, Portal-Overrides stehen in `assets/portal.css` oder als `:global`-Regel im
  Dienst. In „Laufzeit“ und „Einstellungen“ `app.theme` ergänzen.
- Screenshots beider Themes in `docs/screenshots/portal/`.

## Verifikation

1. `pnpm type-check`, `pnpm lint`, `pnpm test`
   - neue Web-Tests in `src/renderer/__tests__/App.spec.ts`: Mit `theme: 'portal'` aus der
     Mock-Bridge (`helpers.ts`) rendert die `PortalShell` mit denselben Seiten, Navigation
     funktioniert, ein Alarm sperrt die Navigation, `data-theme` steht an `<html>`. Dazu ein
     HomeView-Test, in dem der Chip-Wechsel `settings.app.set({ theme })` aufruft.
   - Der Locale-Paritätstest deckt die neuen Schlüssel ab.
2. `pnpm test:e2e`: neuer Fall in einem e2e-Spec. Theme auf START umschalten, App neu starten
   (gleiches Temp-userData), Portal ist noch aktiv.
3. Sichtprüfung im echten Fenster: `pnpm dev --remoteDebuggingPort 9333` mit Timeout (`perl -e
'alarm 120; exec @ARGV'`), `LOGBUCH_DB` und `TRICORDER_USER_DATA` als Temp. Per
   `connectOverCDP` Screenshots von START, logbuch (WO WAR ICH, NEUER EINTRAG), ports, notes
   (unconfigured → Yellow Alert) und einem Red Alert in beiden Themes und beiden Dichten
   (`desk`/`touch`), abgelegt in `docs/screenshots/portal/`. Danach `pnpm dev` beenden.
4. Zum Schluss den Subagent code-simplifier über die Änderungen laufen lassen.

Nichts wird committet ohne ausdrückliches OK.

## Stand der Umsetzung (2026-12-04)

Umgesetzt wie geplant, mit zwei Abweichungen (Alarm-Rand am Hinweis statt an der Inhaltsfläche,
Dienstregeln ohne `:global`). Der Fehler beim Speichern des Themes liegt im Theme-Store
(`error`), nicht in der HomeView, weil der Rahmenwechsel die Seite neu mountet. e2e:
`e2e/theme.spec.ts` (Wechsel, Neustart, Notiztafel im Portal-Look). Screenshots:
`docs/screenshots/portal/`.
