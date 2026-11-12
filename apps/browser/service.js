const { app, ipcMain } = require('electron');
const net = require('net');
const path = require('path');

const PIPE_NAME = '\\\\.\\pipe\\OrbizBrowserOverlay';
let server = null;
let pending = null; // URL received before the overlay was shown

function setup() {
  try { if (server) server.close(); } catch {}

  server = net.createServer((conn) => {
    let buf = '';
    conn.on('data', (chunk) => {
      buf += chunk.toString();
    });
    conn.on('end', () => {
      try {
        const msg = JSON.parse(buf.trim());
        if (msg.cmd === 'open' && msg.url) {
          const overlays = require('../../overlays');
          overlays.open('browser');
          // Tiny delay to ensure the window is ready
          setTimeout(() => {
            const win = require('../../overlays')._getWindow('browser');
            if (win && !win.isDestroyed()) {
              win.webContents.send('browser:navigate', msg.url);
            } else {
              pending = msg.url;
            }
          }, 300);
        }
      } catch {}
      conn.end();
    });
    conn.on('error', () => {});
  });

  server.on('error', () => {});
  server.listen(PIPE_NAME);

  ipcMain.handle('browser:get-pending', () => {
    const url = pending;
    pending = null;
    return url;
  });
}

module.exports = { setup };
