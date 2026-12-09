const { app, BrowserWindow, net, protocol } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

protocol.registerSchemesAsPrivileged([{
  scheme: 'game',
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
}]);

app.whenReady().then(async () => {
  const root = path.join(app.getAppPath(), 'dist');
  protocol.handle('game', request => {
    const url = new URL(request.url);
    const relative = url.pathname.slice(1);
    if (request.method !== 'GET' || url.hostname !== 'local' ||
        !/^(index\.html|game\.json|assets\/[\w.-]+)$/.test(relative) ||
        relative.endsWith('/..') || relative.endsWith('/.')) {
      return new Response(null, { status: 404 });
    }
    return net.fetch(pathToFileURL(path.join(root, relative)).href);
  });
  const window = new BrowserWindow({
    width: 1100, height: 760, autoHideMenuBar: true,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const params = new URLSearchParams({ mode: 'player' });
  if (app.commandLine.hasSwitch('browser-engine-diagnostics')) params.set('diagnostics', '1');
  await window.loadURL('game://local/index.html?' + params);
}).catch(error => {
  require('electron').dialog.showErrorBox('Browser Engine', String(error));
  app.quit();
});

app.on('window-all-closed', () => app.quit());
