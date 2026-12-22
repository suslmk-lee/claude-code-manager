'use strict';
// CCM's own memory and CPU, one line every 10 minutes in <userData>/perf.jsonl: what grows with use shows without anyone
// measuring by hand. Counts only (no session names or paths), kept on this PC, the newest ~2 weeks.
const fs = require('fs'), os = require('os'), path = require('path');
const EVERY = 600000, KEEP = 512 << 10, WARN_MB = 2048;

// m: app.getAppMetrics() (CPU = since the call before, a share of all cores: × cores = Activity Monitor's figure, 100 = one core), winPid: the window's process; the other Tab processes are browser pages
function row(m, winPid, cores = os.cpus().length) {
  const mb = (l) => Math.round(l.reduce((n, p) => n + (p.memory?.workingSetSize || 0), 0) / 1024);
  const cpu = (l) => Math.round(l.reduce((n, p) => n + (p.cpu?.percentCPUUsage || 0), 0) * cores * 10) / 10;
  const of = (l) => ({ mb: mb(l), cpu: cpu(l) });
  const window = m.filter((p) => p.pid === winPid), main = m.filter((p) => p.type === 'Browser'), gpu = m.filter((p) => p.type === 'GPU'), pages = m.filter((p) => p.type === 'Tab' && p.pid !== winPid);
  return { window: of(window), main: of(main), gpu: of(gpu), pages: { n: pages.length, ...of(pages) }, all: of(m) };
}
function append(file, line) {
  try { if (fs.statSync(file).size > KEEP) { const s = fs.readFileSync(file, 'utf8'); fs.writeFileSync(file, s.slice(s.indexOf('\n', s.length >> 1) + 1)); } } catch { /* the first line */ }
  fs.appendFileSync(file, JSON.stringify(line) + '\n', { mode: 0o600 });
}
// win(): the window, or null. warn(mb): its memory passed WARN_MB, told once per run
function start({ app, win, warn }) {
  const file = path.join(app.getPath('userData'), 'perf.jsonl'), t0 = Date.now();
  let told = false;
  const tick = async () => {
    const w = win(); if (!w) return;
    const r = row(app.getAppMetrics(), w.webContents.getOSProcessId());
    const ui = await w.webContents.executeJavaScript('({ tabs: S.tabs.length, terms: S.terms.size, sessions: S.sessions.length, web: [...BR.values()].reduce((n, b) => n + b.tabs.length, 0), heap: Math.round(performance.memory.usedJSHeapSize / 1048576) })').catch(() => ({}));
    append(file, { at: new Date().toISOString(), v: app.getVersion(), up: Math.round((Date.now() - t0) / 60000), front: w.isFocused(), ...ui, ...r });
    if (r.window.mb > WARN_MB && !told) { told = true; warn(r.window.mb); }
  };
  const safe = () => tick().catch(() => {}); // a full disk or a closing window: this line is skipped
  app.getAppMetrics(); // the first line's CPU counts from here
  setTimeout(safe, 60000); setInterval(safe, EVERY);
}
module.exports = { start, row, append, KEEP };
