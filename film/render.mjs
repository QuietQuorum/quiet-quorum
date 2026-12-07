// Renders film/index.html frame by frame in headless Chrome/Edge (DevTools protocol) and pipes JPEG frames to ffmpeg.
// Browser: CHROME env, else Edge on Windows, else google-chrome. Needs ffmpeg on PATH.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const wait = ms => new Promise(r => setTimeout(r, ms));
function browserPath() {
  if (process.env.CHROME) return process.env.CHROME;
  if (process.platform === 'win32') return 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
  return 'google-chrome';
}

/** Opens the stage with this film loaded. Returns { js, frame, close }. */
export async function openStage(film, width = 1920) {
  const height = Math.round(width * 9 / 16);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'film-browser-'));
  const args = ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + profile, '--no-first-run', '--hide-scrollbars',
    '--window-size=' + width + ',' + height, ...(process.env.CI ? ['--no-sandbox'] : []), 'about:blank'];
  const browser = spawn(browserPath(), args, { stdio: 'ignore' });
  // The browser picks a free port itself (a fixed or random one can be reserved by Windows) and writes it to DevToolsActivePort.
  let tabs; for (let i = 0; i < 120 && !tabs; i++) {
    try { const port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').trim().split(/\s+/)[0]; tabs = await (await fetch('http://127.0.0.1:' + port + '/json')).json(); }
    catch { await wait(250); }
  }
  if (!tabs) { browser.kill(); throw new Error('The browser did not start'); }
  const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0; const pend = new Map(), errors = [];
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { pend.get(d.id)?.(d.result || d.error); pend.delete(d.id); }
    if (d.method === 'Runtime.exceptionThrown') errors.push(JSON.stringify(d.params.exceptionDetails).slice(0, 400)); };
  const send = (method, params = {}) => new Promise(r => { pend.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  const js = async e => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); return r.result?.value ?? r.exceptionDetails; };
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: 'window.FILM = ' + JSON.stringify(film) + ';' });
  await send('Page.navigate', { url: pathToFileURL(path.join(HERE, 'index.html')).href + '?w=' + width });
  for (let i = 0; i < 100 && !(await js('window.ready === true')); i++) await wait(100);
  if (errors.length) throw new Error('Stage error: ' + errors[0]);
  const frame = async t => {
    const d = await js(`(draw(${t}), document.getElementById('c').toDataURL('image/jpeg', 0.92))`);
    if (typeof d !== 'string') throw new Error('draw failed at ' + t + ': ' + JSON.stringify(d).slice(0, 600));
    return Buffer.from(d.split(',')[1], 'base64');
  };
  const close = async () => { try { await send('Browser.close'); } catch {} await wait(300); browser.kill();
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 }); } catch { /* the browser may still hold it on Windows */ } };
  return { js, frame, close, errors };
}

/** Writes stills of the given times (seconds) to dir/s-<t>.jpg. */
export async function stills(film, times, dir, width = 1920) {
  const stage = await openStage(film, width);
  try { fs.mkdirSync(dir, { recursive: true }); for (const t of times) fs.writeFileSync(path.join(dir, 's-' + t + '.jpg'), await stage.frame(t)); }
  finally { await stage.close(); }
}

/** The beat timeline (for the soundtrack) and the film's length. */
export async function timeline(film) {
  const stage = await openStage(film, 640);
  try { return { duration: await stage.js('DURATION'), beats: await stage.js('TIMELINE') }; } finally { await stage.close(); }
}

/** Renders the whole film to an mp4 (30 fps, H.264, with the soundtrack if given). */
export async function video(film, outFile, { width = 1280, sound = null, crf = 23, log = console.log } = {}) {
  const stage = await openStage(film, width);
  try {
    const fps = 30, total = await stage.js('DURATION'), n = Math.round(total * fps);
    const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-',
      ...(sound ? ['-i', sound, '-c:a', 'aac', '-b:a', '160k', '-shortest'] : []),
      '-c:v', 'libx264', '-preset', 'medium', '-crf', String(crf), '-pix_fmt', 'yuv420p', '-movflags', '+faststart', outFile], { stdio: ['pipe', 'inherit', 'inherit'] });
    const done = new Promise((r, j) => ff.on('close', code => code ? j(new Error('ffmpeg exited with ' + code)) : r()));
    const t0 = Date.now();
    for (let i = 0; i < n; i++) {
      const buf = await stage.frame((i / fps).toFixed(4));
      if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
      if (i % 300 === 0) log('frame ' + i + ' / ' + n + ' · ' + ((Date.now() - t0) / 1000).toFixed(0) + ' s');
    }
    ff.stdin.end(); await done;
    if (stage.errors.length) throw new Error('Stage error: ' + stage.errors[0]);
  } finally { await stage.close(); }
}
