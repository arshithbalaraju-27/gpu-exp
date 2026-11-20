#!/usr/bin/env node
/**
 * shot-cdp.mjs — Chrome DevTools Protocol screenshot harness.
 * Launches headless Chrome, navigates to a URL, optionally evaluates JS,
 * waits, and captures a PNG. No npm deps — uses Node 22's built-in WebSocket.
 *
 * Usage:
 *   node shot-cdp.mjs --url http://localhost:8131/engine/dev/lab-tree.html \
 *     --out docs/tree-qa-core/01-root.png --wait 3000
 *   node shot-cdp.mjs --url ... --out 02-gpc.png --wait 2000 \
 *     --eval "window.__stager.drillIn('gpc.2')"
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { parseArgs } from 'node:util';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
// A fresh profile + unique port per run: sharing Chrome's default profile makes
// the second launch forward into an existing instance, so runs silently attach
// to a STALE browser (old tabs, old material mutations, CPU contention) — which
// produced non-reproducible captures. Never again.
const PORT = 9400 + Math.floor(Math.random() * 400);
const PROFILE = mkdtempSync(join(tmpdir(), 'shot-cdp-'));

const { values: args } = parseArgs({
  options: {
    url: { type: 'string', default: 'about:blank' },
    out: { type: 'string', default: 'screenshot.png' },
    wait: { type: 'string', default: '3000' },
    eval: { type: 'string', default: '' },
    width: { type: 'string', default: '1280' },
    height: { type: 'string', default: '800' },
    console: { type: 'boolean', default: false },
  },
});

const wait = parseInt(args.wait, 10);
const w = parseInt(args.width, 10);
const h = parseInt(args.height, 10);

mkdirSync(dirname(args.out), { recursive: true });

// Launch Chrome
const chrome = spawn(CHROME, [
  `--headless=new`,
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${PROFILE}`,
  `--no-first-run`,
  `--no-default-browser-check`,
  `--window-size=${w},${h}`,
  `--hide-scrollbars`,
  '--mute-audio',
  '--no-sandbox',
  // Software WebGL (SwiftShader) so headless captures the real 3D scene
  '--use-gl=angle',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--enable-webgl',
  '--ignore-gpu-blocklist',
  '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows',
  '--force-device-scale-factor=1',
  'about:blank',
], { stdio: ['pipe', 'pipe', 'pipe'] });

let chromeStderr = '';
chrome.stderr.on('data', (d) => { chromeStderr += d; });

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function getTarget() {
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const targets = await res.json();
      const page = targets.find(t => t.type === 'page');
      if (page) return page;
    } catch (e) { /* not ready yet */ }
    await sleep(200);
  }
  throw new Error('Chrome did not expose a page target');
}

let msgId = 1;
const pending = new Map();

function cdpSend(ws, method, params = {}) {
  const id = msgId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

function onMessage(ws, cb) {
  const wrapper = (ev) => cb(JSON.parse(ev.data));
  ws.addEventListener('message', wrapper);
  return () => ws.removeEventListener('message', wrapper);
}

function setupDispatcher(ws) {
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(`CDP error: ${JSON.stringify(msg.error)}`));
      else resolve(msg.result);
    }
  });
}

function waitForLoad(ws) {
  return new Promise((resolve) => {
    const off = onMessage(ws, (msg) => {
      if (msg.method === 'Page.loadEventFired') {
        off();
        resolve();
      }
    });
  });
}

async function main() {
  const target = await getTarget();
  const ws = new WebSocket(target.webSocketDebuggerUrl);

  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', reject);
  });

  setupDispatcher(ws);

  const consoleMessages = [];
  const pageErrors = [];
  onMessage(ws, (msg) => {
    if (msg.method === 'Runtime.consoleAPICalled') {
      const text = (msg.params.args || []).map(a => a.value ?? a.description ?? '').join(' ');
      consoleMessages.push(`[${msg.params.type}] ${text}`);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      pageErrors.push(`EXCEPTION: ${d.exception?.description || d.text}`);
    } else if (msg.method === 'Log.entryAdded') {
      pageErrors.push(`LOG[${msg.params.entry.level}]: ${msg.params.entry.text}`);
    }
  });

  await cdpSend(ws, 'Page.enable');
  await cdpSend(ws, 'Runtime.enable');

  // Navigate
  const navPromise = waitForLoad(ws);
  await cdpSend(ws, 'Page.navigate', { url: args.url });
  await navPromise;

  // Wait for initial render
  await sleep(wait);

  // Execute eval if provided
  if (args.eval) {
    const evalResult = await cdpSend(ws, 'Runtime.evaluate', {
      expression: args.eval,
      awaitPromise: true,
      returnByValue: true,
    });
    if (evalResult.exceptionDetails) {
      console.log('EVAL EXCEPTION:', evalResult.exceptionDetails.exception?.description || evalResult.exceptionDetails.text);
    } else if (evalResult.result && evalResult.result.value !== undefined) {
      console.log('EVAL RESULT:', JSON.stringify(evalResult.result.value));
    }
    await sleep(Math.max(1500, wait));
  }

  // Capture screenshot
  const result = await cdpSend(ws, 'Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
  });

  const buf = Buffer.from(result.data, 'base64');
  writeFileSync(args.out, buf);
  console.log(`Screenshot saved: ${args.out} (${buf.length} bytes)`);

  if (args.console && consoleMessages.length > 0) {
    console.log('--- Console output ---');
    for (const m of consoleMessages) console.log(m);
  }
  if (pageErrors.length > 0) {
    console.log('--- Page errors ---');
    for (const m of pageErrors) console.log(m);
  }

  ws.close();
  chrome.kill();
  try { rmSync(PROFILE, { recursive: true, force: true }); } catch (e) { /* best effort */ }
  process.exit(0);
}

main().catch(err => {
  console.error('ERROR:', err.message);
  console.error('Chrome stderr:', chromeStderr.slice(0, 500));
  chrome.kill();
  try { rmSync(PROFILE, { recursive: true, force: true }); } catch (e) { /* best effort */ }
  process.exit(1);
});
