const net = require('net');
const { spawn } = require('child_process');
const path = require('path');

const PIPE = '\\\\.\\pipe\\IrisBrowserSingleInstance';
const IRIS_EXE = path.join(__dirname, '..', 'IrisBrowser', 'dist', 'IrisBrowser', 'IrisBrowser.exe');

function sendCommand(cmd, timeout = 15000) {
  return new Promise((resolve, reject) => {
    let buf = '';
    let done = false;
    const finish = (result) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      client.destroy();
      resolve(result);
    };
    const client = net.connect(PIPE, () => {
      client.write(JSON.stringify(cmd) + '\n');
    });
    client.on('data', (chunk) => {
      buf += chunk.toString();
      const nl = buf.indexOf('\n');
      if (nl !== -1) {
        try { finish(JSON.parse(buf.slice(0, nl))); }
        catch { finish({ error: 'Réponse invalide' }); }
      }
    });
    client.on('end', () => {
      if (!done) {
        try { finish(JSON.parse(buf.trim())); }
        catch { finish({ error: buf ? 'Réponse invalide' : 'Connexion fermée' }); }
      }
    });
    client.on('error', (err) => {
      if (!done) { done = true; clearTimeout(timer); reject(err); }
    });
    const timer = setTimeout(() => {
      if (!done) { done = true; client.destroy(); reject(new Error('Timeout')); }
    }, timeout);
  });
}

// Commands that can take a while (script scans, reload + wait, plugin reload).
const SLOW = { search_scripts: 90000, list_scripts: 45000, get_script_source: 45000,
  live_edit_script: 45000, patch_script: 45000, create_plugin: 45000, get_console: 30000,
  execute_js: 40000, inspect_object: 30000, call_function_on: 30000 };

async function send(cmd) {
  const timeout = SLOW[cmd.cmd] || 15000;
  try {
    return await sendCommand(cmd, timeout);
  } catch (err) {
    // The browser is running but slow: don't relaunch / replay the command.
    if (err && err.message === 'Timeout') return { error: `Délai dépassé (${timeout / 1000}s) pour ${cmd.cmd}` };
    try { spawn(IRIS_EXE, [], { detached: true, stdio: 'ignore' }).unref(); } catch {}
    for (let i = 0; i < 8; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      try { return await sendCommand(cmd, timeout); } catch {}
    }
    return { error: "IrisBrowser ne répond pas. Lance-le d'abord." };
  }
}

// Generic passthrough for the advanced commands (scripts, patches, plugins…).
async function call(cmd, args = {}) { return send({ ...args, cmd }); }

async function navigate(url) { return send({ cmd: 'navigate', url }); }
async function getPageContent() { return send({ cmd: 'get_page_content' }); }
async function listInteractive() { return send({ cmd: 'list_interactive' }); }
async function click(args) { return send({ cmd: 'click', ...args }); }
async function typeText(selector, text, clear) { return send({ cmd: 'type_text', selector, text, clear }); }
async function selectOption(selector, value) { return send({ cmd: 'select_option', selector, value }); }
async function scroll(direction) { return send({ cmd: 'scroll', direction }); }
async function goBack() { return send({ cmd: 'go_back' }); }
async function pressKey(key) { return send({ cmd: 'press_key', key }); }
async function show() { return send({ cmd: 'show' }); }
async function hide() { return send({ cmd: 'hide' }); }
async function executeJS(code, opts = {}) { return send({ ...opts, cmd: 'execute_js', code }); }
async function modifyPage(args) { return send({ cmd: 'modify_page', ...args }); }
function cancel() {}

module.exports = { navigate, getPageContent, listInteractive, click, typeText, selectOption, scroll, goBack, pressKey, show, hide, executeJS, modifyPage, call, cancel };
