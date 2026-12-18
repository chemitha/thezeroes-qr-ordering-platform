const { app, BrowserWindow, Menu, Tray, shell, nativeImage } = require('electron');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const { pathToFileURL } = require('node:url');
const { spawn } = require('node:child_process');
const pkg = require('../package.json');

if (!app.isPackaged) {
  app.setPath('userData', path.join(app.getPath('appData'), 'thezeroes-pos-dev'));
}

const LOCAL_APP_VERSION = String(pkg.version || '');
const PREFERRED_PORT = Number(process.env.PORT || 3000);
const FALLBACK_PORTS = [PREFERRED_PORT, 17300, 17301, 17302];
let activePort = PREFERRED_PORT;
const getHubUrl = () => `http://localhost:${activePort}`;

let mainWindow = null;
let serverProc = null;
let tray = null;
let isQuitting = false;

function waitForServer(timeoutMs = 20000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const ping = () => {
      const req = http.get(`${getHubUrl()}/api/health`, (res) => {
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

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function isServerAlreadyRunning(port = activePort) {
  return new Promise((resolve) => {
    const req = http.get(`http://localhost:${port}/api/health`, (res) => {
      let body = '';
      res.on('data', (chunk) => {
        body += chunk;
      });
      res.on('end', () => {
        if (res.statusCode !== 200) return resolve(false);
        try {
          const parsed = JSON.parse(body);
          resolve(
            parsed &&
              parsed.service === 'thezeroes-saas' &&
              (!LOCAL_APP_VERSION || parsed.appVersion === LOCAL_APP_VERSION),
          );
        } catch {
          resolve(false);
        }
      });
    });
    req.on('error', () => resolve(false));
    req.setTimeout(500, () => {
      req.destroy();
      resolve(false);
    });
  });
}

function isPortFree(port) {
  return new Promise((resolve) => {
    const tester = net.createServer();
    tester.once('error', () => resolve(false));
    tester.once('listening', () => {
      tester.close(() => resolve(true));
    });
    tester.listen(port, '0.0.0.0');
  });
}

async function resolveHubPort() {
  if (await isServerAlreadyRunning(PREFERRED_PORT)) {
    return { port: PREFERRED_PORT, reuseExisting: true };
  }
  for (const candidate of FALLBACK_PORTS) {
    if (await isPortFree(candidate)) {
      return { port: candidate, reuseExisting: false };
    }
  }
  return { port: 17300, reuseExisting: false };
}

async function startLocalServer() {
  const resolved = await resolveHubPort();
  activePort = resolved.port;
  if (resolved.reuseExisting) {
    return;
  }
  const rootDir = path.resolve(__dirname, '..');
  if (app.isPackaged) {
    const userDataDir = app.getPath('userData');
    process.chdir(userDataDir);
    process.env.NODE_ENV = 'production';
    process.env.LOCAL_HUB_MODE = 'true';
    process.env.THEZEROES_EMBEDDED = '1';
    process.env.THEZEROES_DIST_DIR = path.join(rootDir, 'dist');
    process.env.PORT = String(activePort);
    const serverBundle = path.join(rootDir, 'dist-server', 'server.mjs');
    const mod = await import(pathToFileURL(serverBundle).href);
    await mod.startServer();
    return;
  }

  const tsxCli = path.join(rootDir, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const serverEntry = path.join(rootDir, 'server.ts');
  serverProc = spawn(process.execPath, [tsxCli, serverEntry, '--local-hub'], {
    cwd: rootDir,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', PORT: String(activePort) },
    stdio: 'inherit',
  });
}

function getAppIcon() {
  const iconPath = path.join(__dirname, '..', 'public', 'icon-512.png');
  const img = nativeImage.createFromPath(iconPath);
  return img.isEmpty() ? undefined : img;
}

function createWindow(startupError) {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#0B0B0F',
    autoHideMenuBar: true,
    title: 'TheZeroes Counter POS',
    icon: getAppIcon(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (startupError) {
    const msg = String(startupError instanceof Error ? startupError.message : startupError)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    mainWindow.loadURL(
      `data:text/html;charset=utf-8,${encodeURIComponent(
        `<!doctype html><html><body style="margin:0;background:#0b0b0f;color:#fff;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:24px"><div style="max-width:520px;background:#1c1c1e;border:1px solid rgba(255,255,255,0.12);border-radius:16px;padding:24px"><h2 style="margin:0 0 8px;color:#ff453a">Local POS Server Error</h2><p style="margin:0 0 12px;color:#b4b4bd;font-size:14px">Could not start the embedded Counter POS server.</p><pre style="margin:0;padding:12px;background:#000;border-radius:10px;color:#ff9f9a;font-size:12px;white-space:pre-wrap">${msg}</pre></div></body></html>`,
      )}`,
    );
  } else {
    mainWindow.loadURL(`${getHubUrl()}/login`);
  }
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (!url.startsWith(getHubUrl())) {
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
    const appIcon = getAppIcon();
    const icon = appIcon ? appIcon.resize({ width: 16, height: 16 }) : nativeImage.createEmpty();
    tray = new Tray(icon);
    tray.setToolTip('TheZeroes Counter POS & Local Hub');
    tray.setContextMenu(
      Menu.buildFromTemplate([
        {
          label: 'Open Counter POS',
          click: () => {
            if (mainWindow) {
              mainWindow.show();
              mainWindow.loadURL(`${getHubUrl()}/cashier`);
            }
          },
        },
        {
          label: 'Open Property Admin',
          click: () => {
            if (mainWindow) {
              mainWindow.show();
              mainWindow.loadURL(`${getHubUrl()}/admin`);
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
  Menu.setApplicationMenu(null);
  let startupError = null;
  try {
    await startLocalServer();
    await waitForServer();
  } catch (err) {
    console.error(err);
    startupError = err;
  }
  createWindow(startupError);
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
