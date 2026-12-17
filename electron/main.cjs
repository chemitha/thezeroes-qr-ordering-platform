const { app, BrowserWindow, Menu, Tray, shell, nativeImage } = require('electron');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const PORT = Number(process.env.PORT || 3000);
const HUB_URL = `http://localhost:${PORT}`;

let mainWindow = null;
let serverProc = null;
let tray = null;
let isQuitting = false;

function waitForServer(timeoutMs = 20000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const ping = () => {
      const req = http.get(`${HUB_URL}/api/health`, (res) => {
        res.resume();
        if (res.statusCode === 200) return resolve();
        retry();
      });
      req.on('error', retry);
      req.setTimeout(1500, () => {
        req.destroy();
        retry();
      });
    };
    const retry = () => {
      if (Date.now() - start >= timeoutMs) {
        return reject(new Error('Local POS server timed out starting.'));
      }
      setTimeout(ping, 350);
    };
    ping();
  });
}

function startLocalServer() {
  const rootDir = path.resolve(__dirname, '..');
  const tsxCli = path.join(rootDir, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const serverEntry = path.join(rootDir, 'server.ts');
  serverProc = spawn(process.execPath, [tsxCli, serverEntry, '--local-hub'], {
    cwd: rootDir,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', PORT: String(PORT) },
    stdio: 'inherit',
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 960,
    minHeight: 640,
    title: 'TheZeroes Counter POS',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.loadURL(`${HUB_URL}/cashier`);
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (!url.startsWith(HUB_URL)) {
      shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  mainWindow.on('close', (e) => {
    if (!isQuitting && tray) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
}

function setupTray() {
  try {
    const icon = nativeImage.createEmpty();
    tray = new Tray(icon);
    tray.setToolTip('TheZeroes Counter POS & Local Hub');
    tray.setContextMenu(
      Menu.buildFromTemplate([
        {
          label: 'Open Counter POS',
          click: () => {
            if (mainWindow) {
              mainWindow.show();
              mainWindow.loadURL(`${HUB_URL}/cashier`);
            }
          },
        },
        {
          label: 'Open Property Admin',
          click: () => {
            if (mainWindow) {
              mainWindow.show();
              mainWindow.loadURL(`${HUB_URL}/admin`);
            }
          },
        },
        { type: 'separator' },
        {
          label: 'Quit TheZeroes POS',
          click: () => {
            isQuitting = true;
            app.quit();
          },
        },
      ]),
    );
  } catch {
    // Tray optional on headless environments
  }
}

function initAutoUpdater() {
  try {
    const { autoUpdater } = require('electron-updater');
    autoUpdater.checkForUpdatesAndNotify().catch(() => {});
  } catch {
    // electron-updater optional in dev
  }
}

app.whenReady().then(async () => {
  startLocalServer();
  try {
    await waitForServer();
  } catch (err) {
    console.error(err);
  }
  createWindow();
  setupTray();
  initAutoUpdater();
});

app.on('before-quit', () => {
  isQuitting = true;
  if (serverProc && !serverProc.killed) {
    serverProc.kill();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && isQuitting) {
    app.quit();
  }
});
