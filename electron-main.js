import { app, BrowserWindow } from 'electron';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = process.env.PORT || 3000;

function createWindow() {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false
    },
    title: 'Rupa Print World',
    autoHideMenuBar: true
  });
  win.loadURL(`http://localhost:${PORT}`);
}

import { startServer } from './server.js';

app.whenReady().then(async () => {
  const portableDir = process.env.PORTABLE_EXECUTABLE_DIR;
  if (portableDir && portableDir.length > 0) {
    process.env.BILLING_DATA_DIR = path.join(portableDir, 'data');
  } else {
    process.env.BILLING_DATA_DIR = path.join(app.getPath('userData'), 'data');
  }
  
  try {
    await startServer();
    createWindow();
  } catch (err) {
    console.error('Failed to start server:', err);
    app.quit();
  }
  
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
