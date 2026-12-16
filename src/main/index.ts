import { join } from 'path'
import { app, BrowserWindow, shell } from 'electron'
import { DnfHelperAuthManager } from './auth/helperAuth'
import { QqAuthManager } from './auth/qqAuth'
import { DnfGameDataService } from './dnf/serverAndRole'
import { registerIpcHandlers } from './ipc/handlers'
import { FileLogger } from './logger/fileLogger'
import { ActivitySniffer } from './sniffer/activitySniffer'
import { ConfigStore } from './store/configStore'

let mainWindow: BrowserWindow | null = null

function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1200,
    height: 780,
    minWidth: 960,
    minHeight: 640,
    title: 'DNF 蚊子腿领奖助手',
    icon: join(app.getAppPath(), 'build/icon.png'),
    backgroundColor: '#0b0f19',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })

  win.once('ready-to-show', () => {
    win.show()
  })

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url)
    }
    return { action: 'deny' }
  })

  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }

  win.on('closed', () => {
    mainWindow = null
  })

  return win
}

app.whenReady().then(() => {
  const store = new ConfigStore()

  const authManager = new QqAuthManager(store, (snapshot) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('auth:changed', snapshot)
    }
  })

  const sniffer = new ActivitySniffer(authManager, {
    onCapturedUpdate: (items) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('sniffer:captured', items)
      }
    },
    onStatusChange: (status) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('sniffer:status', status)
      }
    }
  })

  const dnfGameData = new DnfGameDataService(authManager)
  const logger = new FileLogger()
  const helperAuthManager = new DnfHelperAuthManager({
    store,
    qqAuth: authManager,
    logger,
    onAuthChanged: (snapshot) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('auth:changed', snapshot)
      }
    }
  })

  registerIpcHandlers({
    getMainWindow: () => mainWindow,
    store,
    authManager,
    helperAuthManager,
    dnfGameData,
    sniffer,
    logger
  })

  mainWindow = createMainWindow()

  app.on('before-quit', () => {
    void authManager.persistSessionCookies().catch(() => {})
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
