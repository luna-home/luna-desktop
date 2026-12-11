# Luna Portal (Kopie)

Zweites Aussehen des Tricorders: der Look von `kuckelsberg.de` aus dem Repo
`../luna-portal` (Stand Commit `b69dc94`). Plan: `docs/plan-portal-theme.md`.

| Datei        | Herkunft in luna-portal                                                                                                                      |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `tokens.css` | `src/index.css` (`@theme`: Farben, Fonts, Animationen), `src/App.tsx` (Himmel, Sterne), `src/components/*.tsx` (Glas, Verlauf, Glow, Radien) |
| `moon.svg`   | `public/moon.svg` unverändert                                                                                                                |

`tokens.css` übernimmt das `@theme` des Portals vollständig, auch was der Tricorder (noch) nicht
nutzt (`--color-luna-link-hover`, `--color-luna-green`, `lunaFloat`): So bleibt der Abgleich mit
luna-portal ein Zeilenvergleich.

Fonts: Orbitron und Space Grotesk kommen selbst gehostet aus
`@fontsource-variable/orbitron` und `@fontsource-variable/space-grotesk` (in `main.ts`
importiert), nicht von Google Fonts.

## Wie das Theme wirkt

- `settings.app.theme` (`console` | `portal`, Standard `console`) wird vor dem Mount geladen und
  hängt als `data-theme` an `<html>` (`src/renderer/platform/theme.ts`). Umschalten: Chip-Reihe
  DESIGN auf START.
- `App.vue` tauscht den Rahmen: `LcPanel` (Konsole) oder `PortalShell.vue` (Portal), gleiche
  Props.
- Alles im Rahmen bleibt Luna Console (`Lc*`, `.lc-*`). `src/renderer/assets/portal.css`
  überschreibt diese Klassen unter `:root[data-theme='portal']`: Die Farbvariablen
  `--color-lcars-*` behalten ihre Rolle und bekommen Portal-Werte, Formen (`.lc-bg-*`) werden
  zu Glas mit Akzentfarbe.

## Farbzuordnung

| Konsole (Rolle)         | Portal                           |
| ----------------------- | -------------------------------- |
| `orange` (Werte, Titel) | `--color-luna-bright` `#eaf1ff`  |
| `lavender` (Labels)     | `--color-luna-muted` `#8494b8`   |
| `cream` (sekundär)      | `--color-luna-subtle` `#9fb0d0`  |
| `ink` (Text auf Form)   | `--color-luna-bright`            |
| `red` / `armed`         | `--color-luna-offline` `#ff4466` |
| `online`                | `--color-luna-online` `#00ff88`  |
| `inactive`              | `--color-luna-dim` `#5b7099`     |

Akzent einer Form (`.lc-bg-<name>` → `--accent`):

| Name           | Akzent                          |
| -------------- | ------------------------------- |
| `orange`       | `--color-luna-orange` `#ff952e` |
| `lavender`     | `--color-luna-blue` `#2e7bff`   |
| `mauve`        | `--color-luna-violet` `#8c6bff` |
| `peach`        | `--color-luna-cyan` `#38e1ff`   |
| `cream`        | `--color-luna-subtle`           |
| `red`, `armed` | `--color-luna-offline`          |
| `inactive`     | Weiß, halbtransparent           |

Gedrückt, gewählt, aktuelle Seite: Verlauf Blau→Cyan (`--gradient-primary`) mit Glow, wie der
Anmelden-Button des Portals.

## Nachziehen

Ändert sich das Portal: `src/index.css`, `src/App.tsx` und `public/moon.svg` in luna-portal
mit diesen Dateien vergleichen, Werte übernehmen und den Commit oben anpassen. Danach beide
Themes ansehen (Screenshots in `docs/screenshots/portal/`).
