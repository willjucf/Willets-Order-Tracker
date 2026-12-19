import { app, BrowserWindow, shell, Menu, dialog } from 'electron'
import { spawn, spawnSync, ChildProcess } from 'child_process'
import path from 'path'
import http from 'http'
import fs from 'fs'

const BACKEND_PORT = 8420
const BACKEND_URL = `http://127.0.0.1:${BACKEND_PORT}`
// Must match the PyInstaller --name in build.bat and the taskkill in build/installer.nsh.
const BACKEND_EXE = 'order-tracker-backend.exe'

let mainWindow: BrowserWindow | null = null
let backendProcess: ChildProcess | null = null
let backendKilled = false
let backendExitCode: number | null = null
let backendOutput = ''

// Same folder the backend keeps its database in (%APPDATA%\WalmartOrderTracker).
function backendLogPath(): string {
  return path.join(app.getPath('appData'), 'WalmartOrderTracker', 'backend.log')
}

function startBackend(): ChildProcess | null {
  const isDev = !app.isPackaged

  if (isDev) {
    // In dev the backend is started separately by `npm run dev:backend`
    // (via concurrently). Don't spawn a second one here — it would fight for
    // port 8420. Just wait for the external one in waitForBackend().
    return null
  }

  // In production, spawn the bundled backend executable. Its output goes to
  // backend.log so a crash on someone else's PC can be diagnosed.
  let log: fs.WriteStream | null = null
  try {
    fs.mkdirSync(path.dirname(backendLogPath()), { recursive: true })
    log = fs.createWriteStream(backendLogPath(), { flags: 'w' })
  } catch {}

  const record = (data: Buffer) => {
    const text = data.toString()
    backendOutput = (backendOutput + text).slice(-4000)
    log?.write(text)
  }

  const backendPath = path.join(process.resourcesPath, 'backend', BACKEND_EXE)
  const proc = spawn(backendPath, [], { stdio: 'pipe', windowsHide: true })
  proc.stdout?.on('data', record)
  proc.stderr?.on('data', record)
  proc.on('error', (err) => record(Buffer.from(`Failed to launch ${backendPath}: ${err.message}\n`)))
  proc.on('exit', (code) => {
    backendExitCode = code ?? -1
    log?.end()
  })
  return proc
}

function showBackendError() {
  const tail = backendOutput.trim().split(/\r?\n/).slice(-12).join('\n')
  dialog.showMessageBoxSync({
    type: 'error',
    title: "Willet's Order Tracker",
    message: 'The background service failed to start, so email connection and scanning will not work.',
    detail:
      (backendExitCode != null
        ? `The service exited with code ${backendExitCode}.`
        : `Nothing answered on port ${BACKEND_PORT}. Another program (or another copy of this app) may be using it.`) +
      (tail ? `\n\nLast output:\n${tail}` : '') +
      `\n\nFull log: ${backendLogPath()}`,
  })
}

// Kill the backend and its ENTIRE process tree. `child.kill()` alone only
// signals the direct child; the bundled backend exe (PyInstaller onefile) spawns its own Python child
// (which runs uvicorn), so a plain kill leaves that grandchild alive and still
// holding port 8420 — the "orphaned backend" that survives the red X. On
// Windows, taskkill /T kills the whole tree, /F forces it. Synchronous so it
// completes before the app process itself exits.
function killBackend() {
  if (backendKilled) return
  backendKilled = true

  const proc = backendProcess
  backendProcess = null
  if (!proc || proc.pid == null) return

  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore' })
    } else {
      proc.kill('SIGTERM')
    }
  } catch (e) {
    console.error('Failed to kill backend:', e)
  }
}

function waitForBackend(maxRetries = 30): Promise<void> {
  return new Promise((resolve, reject) => {
    let retries = 0

    function check() {
      const req = http.get(`${BACKEND_URL}/api/stats`, (res) => {
        if (res.statusCode === 200) {
          resolve()
        } else {
          retry()
        }
      })
      req.on('error', retry)
      req.setTimeout(1000, retry)
    }

    function retry() {
      retries++
      // Bundled backend already died — no point waiting out the full timeout.
      if (backendExitCode != null) {
        reject(new Error('Backend exited'))
      } else if (retries >= maxRetries) {
        reject(new Error('Backend failed to start'))
      } else {
        setTimeout(check, 500)
      }
    }

    check()
  })
}

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1500,
    height: 1000,
    minWidth: 1200,
    minHeight: 800,
    title: "Willet's Order Tracker",
    backgroundColor: '#121212',
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  // Open external links in default browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })

  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL)
  } else {
    mainWindow.loadFile(path.join(__dirname, '../../dist/index.html'))
  }

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

app.whenReady().then(async () => {
  // Remove the native menu bar (File, Edit, View, etc.)
  Menu.setApplicationMenu(null)

  // Start backend
  backendProcess = startBackend()

  let backendFailed = false
  try {
    await waitForBackend()
  } catch (e) {
    console.error('Failed to start backend:', e)
    backendFailed = app.isPackaged
  }

  await createWindow()
  if (backendFailed) showBackendError()
})

// Pressing the red X closes the window → window-all-closed fires. Kill the
// backend tree first, then quit.
app.on('window-all-closed', () => {
  killBackend()
  app.quit()
})

// Fires on every quit path (including app.quit() above and OS-initiated quit).
// Belt-and-suspenders so the backend never survives the app.
app.on('before-quit', killBackend)
app.on('will-quit', killBackend)

// If the main process is torn down without a normal quit (e.g. terminated),
// still make a best-effort attempt to take the backend tree down with it.
process.on('exit', killBackend)
process.on('SIGINT', () => {
  killBackend()
  process.exit(0)
})
process.on('SIGTERM', () => {
  killBackend()
  process.exit(0)
})

app.on('activate', () => {
  if (mainWindow === null) {
    createWindow()
  }
})
