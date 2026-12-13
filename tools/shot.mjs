// Headless-Chrome screenshot + console capture over the DevTools protocol (Node >= 22, no deps).
//   CHROME=/path/to/chrome node tools/shot.mjs <url> <out.png> [width] [height] [waitMs] [evalJs]
// Waits for window.tml.ready and PLATEAU tiles to finish loading, then waits waitMs more.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [url, out, wArg, hArg, waitArg, evalJs = ''] = process.argv.slice(2);
const W = +(wArg || 1920), H = +(hArg || 1080), WAIT = +(waitArg || 4000);
const CHROME = process.env.CHROME || 'chromium';
const port = 9500 + Math.floor(Math.random() * 400);
const proc = spawn(CHROME, [`--remote-debugging-port=${port}`, '--headless', `--window-size=${W},${H}`, '--hide-scrollbars',
  '--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
  '--force-device-scale-factor=1', `--user-data-dir=${mkdtempSync(join(tmpdir(), 'tml-'))}`, 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let ws;
for (let i = 0; i < 50; i++) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    const page = list.find((t) => t.type === 'page');
    if (page) { ws = new WebSocket(page.webSocketDebuggerUrl); break; }
  } catch {}
  await sleep(200);
}
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pending = new Map();
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.consoleAPICalled') console.log(`[console.${m.params.type}]`, m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 400));
  if (m.method === 'Runtime.exceptionThrown') console.log('[exception]', m.params.exceptionDetails.exception?.description?.slice(0, 600) || m.params.exceptionDetails.text);
  if (m.method === 'Log.entryAdded' && m.params.entry.level !== 'verbose') console.log('[log]', m.params.entry.level, m.params.entry.text.slice(0, 300), m.params.entry.url || '');
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const evaluate = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;

await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url });
const t0 = Date.now();
while (Date.now() - t0 < 120000) {
  const st = await evaluate(`(() => { const t = window.tml; if (!t || !t.ready) return 'init'; const ts = t.registry.layers.get('plateau-bldg').tileset; return ts && ts.tilesLoaded && t.viewer.scene.globe.tilesLoaded ? 'done' : 'tiles'; })()`);
  if (st === 'done') break;
  await sleep(500);
}
console.log('ready after', Date.now() - t0, 'ms');
if (evalJs) { console.log('eval ->', JSON.stringify(await evaluate(evalJs))); await sleep(WAIT); }
await sleep(WAIT);
// wait again for tiles after any camera change
for (let i = 0; i < 60; i++) {
  const st = await evaluate(`(() => { const t = window.tml; const ts = t.registry.layers.get('plateau-bldg').tileset; return ts?.tilesLoaded && t.viewer.scene.globe.tilesLoaded; })()`);
  if (st) break; await sleep(500);
}
await sleep(1500);
const shot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
console.log('saved', out);
proc.kill(); process.exit(0);
