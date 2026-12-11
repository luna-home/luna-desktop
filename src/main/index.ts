import { join } from 'node:path'

import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  net,
  Notification,
  safeStorage,
  shell,
} from 'electron'

import { DEFAULT_LOCALE, type Locale, pickLocale } from '@shared/locale'

import appIcon from '../../assets/logo/tricorder-icon-1024.png?asset'
import trayIcon from './assets/tray.png?asset'
import trayIcon2x from './assets/tray@2x.png?asset'
import trayTemplate from './assets/trayTemplate.png?asset'
import trayTemplate2x from './assets/trayTemplate@2x.png?asset'
import { applyLoginItem, setupAppSettings } from './app-settings'
import { type AppEnv, parseEnv } from './app-env'
import { setupAuthIpc } from './auth/ipc'
import { resolveIssuer } from './auth/issuer'
import { loginPage } from './auth/page'
import { AuthSession } from './auth/session'
import { AUTOSTART_NAME, removeLegacyAutostart, xdgLoginItems } from './autostart-linux'
import { MAIN_MESSAGES } from './i18n'
import { createLoggerFactory } from './logger'
import {
  adoptLegacySettings,
  HIDDEN_ARG,
  legacyUserDataCandidates,
  resolveUserData,
  startedHidden,
} from './paths'
import { SecretStore } from './secret-store'
import { ServiceHost } from './service-host'
import { serviceNames, serviceSources } from './services'
import { SettingsStore } from './settings-store'
import { createTray } from './tray'
import { isAppUrl } from './urls'
import { createMainWindow, hardenSessions, rendererUrl } from './window'

// Fail fast on a bad environment, before anything (userData, logs, the DB path) depends on it.
const env = parseEnv(process.env)
if (!env.ok) {
  console.error(`[tricorder] invalid environment:\n${env.message}`)
  void app.whenReady().then(() => {
    dialog.showErrorBox(MAIN_MESSAGES[pickLocale(app.getLocale())].envInvalid, env.message)
    app.exit(1)
  })
} else {
  start(env.env)
}

function start(appEnv: AppEnv): void {
  // Must happen before `ready` and before the single-instance lock, which lives in userData.
  const location = {
    env: appEnv,
    argv: process.argv,
    isPackaged: app.isPackaged,
    appData: app.getPath('appData'),
  }
  const userData = resolveUserData(location)
  if (userData) app.setPath('userData', userData)
  // Settings of the former identity (Tricorder), taken over once on the first start.
  const legacyUserData = legacyUserDataCandidates(location)

  // `electron-vite dev` kills and respawns Electron on every main rebuild; the new process would
  // lose the race for the lock. Dev has its own userData folder, so it goes without the lock.
  const devServer = !app.isPackaged && Boolean(process.env.ELECTRON_RENDERER_URL)
  if (!devServer && !app.requestSingleInstanceLock()) {
    app.quit()
  } else {
    run(appEnv, legacyUserData)
  }
}

function run(appEnv: AppEnv, legacyUserData: string[]): void {
  const mac = process.platform === 'darwin'
  const logs = createLoggerFactory({
    dir: join(app.getPath('userData'), 'logs'),
    console: !app.isPackaged,
  })
  const log = logs('tricorder')

  let win: BrowserWindow | undefined
  let quitting = false
  let appUrl = ''
  // Decided once `ready` (app.getLocale needs it); tray, window and renderer all use it.
  let locale: Locale = DEFAULT_LOCALE

  const showWindow = () => {
    if (!win || win.isDestroyed()) {
      win = createMainWindow({
        appUrl,
        title: MAIN_MESSAGES[locale].title,
        locale,
        hideOnClose: () => !quitting,
        icon: process.platform === 'linux' ? appIcon : undefined,
      })
      return
    }
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  }

  /** Takes over `settings.json` of the Tricorder; must run before the settings store reads. */
  const adoptSettings = (candidates: string[]) => {
    try {
      const result = adoptLegacySettings(app.getPath('userData'), candidates)
      if (result.kind !== 'adopted') return
      log.info(`settings taken over from ${result.from}`)
      if (process.platform === 'linux' && removeLegacyAutostart())
        log.info('removed the Tricorder autostart entry')
    } catch (error) {
      log.error('taking over the Tricorder settings failed', error)
    }
  }

  app.on('second-instance', showWindow)
  app.on('before-quit', () => {
    quitting = true
  })
  // The app lives on in the tray; quit only via the tray, Cmd+Q or the app menu.
  app.on('window-all-closed', () => {})

  void app
    .whenReady()
    .then(async () => {
      log.info(
        `main started (electron ${process.versions.electron}, userData ${app.getPath('userData')}, locale ${app.getLocale()})`,
      )
      // The packaged app takes its icon from the bundle; in dev the dock would show Electron's.
      if (mac && !app.isPackaged) app.dock?.setIcon(appIcon)
      locale = pickLocale(app.getLocale())
      appUrl = rendererUrl()
      hardenSessions(appUrl)

      adoptSettings(legacyUserData)
      const settings = new SettingsStore(join(app.getPath('userData'), 'settings.json'), log)
      const secrets = new SecretStore(
        join(app.getPath('userData'), 'secrets.json'),
        safeStorage,
        log,
      )

      const appSettings = setupAppSettings({
        ipc: ipcMain,
        store: settings,
        log,
        applyAutostart: (enabled) => {
          if (!app.isPackaged) {
            log.info(`autostart ${enabled ? 'on' : 'off'}: only applied in the packaged app`)
            return
          }
          const args = mac ? [] : [HIDDEN_ARG]
          const items =
            process.platform === 'linux'
              ? xdgLoginItems({
                  name: AUTOSTART_NAME,
                  title: MAIN_MESSAGES[locale].title,
                  execPath: process.execPath,
                  args,
                })
              : {
                  get: () => app.getLoginItemSettings({ args }),
                  set: (openAtLogin: boolean) => app.setLoginItemSettings({ openAtLogin, args }),
                }
          applyLoginItem(items, enabled)
        },
      })

      // The app's one login. Loaded before the services start: they get it through `ctx.auth`.
      const authLog = logs('auth')
      const auth = new AuthSession({
        issuer: () =>
          resolveIssuer({
            env: appEnv.LUNA_AUTH_ISSUER,
            settings: appSettings.settings.get().authIssuer,
            build: __LUNA_AUTH_ISSUER__,
          }),
        secrets: secrets.forApp(),
        fetch: (input, init) => net.fetch(input as string, init),
        openExternal: (url) => shell.openExternal(url),
        pages: {
          done: loginPage(locale, MAIN_MESSAGES[locale].loginPage.done),
          failed: loginPage(locale, MAIN_MESSAGES[locale].loginPage.failed),
        },
        log: authLog,
      })
      await auth.init()
      const stopIssuerWatch = appSettings.settings.onChange((next, previous) => {
        if (next.authIssuer !== previous.authIssuer) void auth.reload()
      })
      const isTrustedSender = (event: unknown) => {
        const url = (event as Electron.IpcMainInvokeEvent).senderFrame?.url
        return url !== undefined && isAppUrl(url, appUrl)
      }
      const broadcast = (channel: string, payload?: unknown) => {
        for (const window of BrowserWindow.getAllWindows()) {
          if (!window.isDestroyed()) window.webContents.send(channel, payload)
        }
      }
      const authIpc = setupAuthIpc({
        ipc: ipcMain,
        session: auth,
        saveIssuer: async (url) => {
          await appSettings.settings.set({ authIssuer: url })
        },
        broadcast,
        isTrustedSender,
        log: authLog,
      })

      const host = new ServiceHost({
        ipc: ipcMain,
        broadcast,
        settings,
        secrets: (id) => secrets.forService(id),
        auth,
        notify: (title, body) => {
          if (!Notification.isSupported()) return
          const notification = new Notification({ title, body })
          notification.on('click', showWindow)
          notification.show()
        },
        logger: logs,
        isTrustedSender,
      })

      const tray = createTray({
        icon: mac
          ? { x1: trayTemplate, x2: trayTemplate2x, template: true }
          : { x1: trayIcon, x2: trayIcon2x, template: false },
        messages: MAIN_MESSAGES[locale],
        serviceName: serviceNames(locale),
        services: () => host.list(),
        open: showWindow,
        quit: () => app.quit(),
      })
      host.onStatus(() => tray.refresh())

      let stopped = false
      app.on('will-quit', (event) => {
        if (stopped) return
        event.preventDefault()
        void (async () => {
          try {
            await host.stop()
            authIpc.dispose()
            stopIssuerWatch()
            appSettings.dispose()
            await Promise.all([settings.flush(), secrets.flush()])
          } catch (error) {
            log.error('shutdown failed', error)
          } finally {
            stopped = true
            tray.destroy()
            log.info('main stopped')
            // Not from a microtask: Electron ignores quit() until the prevented will-quit returned.
            setTimeout(() => app.quit(), 0)
          }
        })()
      })

      const hidden = startedHidden(
        process.argv,
        mac && app.getLoginItemSettings().wasOpenedAtLogin === true,
      )
      // Handlers are registered synchronously at the start of host.start(), before the window loads.
      const started = host.start(serviceSources())
      tray.refresh()
      if (!hidden) showWindow()
      app.on('activate', showWindow)
      // Ask the login server early whether the stored login is still valid: an ended session then
      // shows the login screen right away instead of on the first service call. Offline: stays.
      if (auth.currentUser()) auth.accessToken().catch(() => {})
      await started
      tray.refresh()
    })
    .catch((error: unknown) => {
      log.error('start failed', error)
    })
}
