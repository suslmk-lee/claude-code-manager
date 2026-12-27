'use strict';
// 앱 안에서 Claude Code 설치 · 로그인 (처음 설정 › 준비 확인) :: CCM only runs Anthropic's own installer and `claude auth login`. The
// sign-in happens in the user's default browser; CCM sees neither a password nor a token. macOS · Linux for now (main.js refuses on Windows).
const { spawn } = require('child_process');
const INSTALL = 'curl -fsSL https://claude.ai/install.sh | bash'; // the command of code.claude.com/docs/en/setup: verifies its download's SHA-256 itself
const clean = (s) => String(s).replace(/\x1b\[[0-9;?]*[a-zA-Z]|\x1b\][^\x07]*\x07/g, '').replace(/\r/g, '\n');
const lastLine = (s) => clean(s).split('\n').map((l) => l.trim()).filter(Boolean).pop() || '';

// → { ok, output }: the installer's last lines. No sudo, everything under the user's home (~/.local/bin/claude)
function install({ env, onLine = () => {}, cmd = INSTALL, timeout = 600000 }) {
  return new Promise((res) => {
    let out = '', p;
    try { p = spawn('/bin/bash', ['-c', cmd], { env, stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { return res({ ok: false, output: e.message }); }
    const take = (d) => { out = (out + d).slice(-8000); onLine(lastLine(out)); };
    p.stdout.on('data', take); p.stderr.on('data', take);
    const t = setTimeout(() => { out += `\n${Math.round(timeout / 60000)}분 안에 끝나지 않아 멈췄습니다`; p.kill(); }, timeout);
    p.on('error', (e) => { clearTimeout(t); res({ ok: false, output: e.message }); });
    p.on('close', (code) => { clearTimeout(t); res({ ok: code === 0, output: clean(out).trim().split('\n').slice(-6).join('\n') }); });
  });
}

// what `claude auth login` has printed so far → { url, asks }: the address to open by hand when the browser did not, and whether it
// takes the code the browser shows ("Opening browser to sign in… / If the browser didn't open, visit: <url> / Paste code here if prompted >")
function loginSeen(text) {
  const t = clean(text), at = t.indexOf('visit:');
  return { url: (at < 0 ? null : /https:\/\/[^\s]+/.exec(t.slice(at))?.[0]) || null, asks: /Paste code here/i.test(t) };
}
let live = null; // one sign-in at a time
// onState: { state: 'waiting', url, asks } while it waits for the browser, then once { state: 'exit', cancelled, note }
function login({ pty, bin, env, onState }) {
  cancel();
  const p = pty.spawn(bin, ['auth', 'login'], { name: 'xterm-256color', cols: 240, rows: 30, env }); // a pty: it reads the pasted code from a terminal
  let out = '';
  p.onData((d) => { out = (out + d).slice(-32768); if (live === p) onState({ state: 'waiting', ...loginSeen(out) }); });
  p.onExit(() => { const cancelled = live !== p; if (!cancelled) live = null; onState({ state: 'exit', cancelled, note: lastLine(out) }); });
  live = p;
}
// the code the browser showed, typed into the waiting sign-in
function code(text) { const c = String(text || '').trim(); if (!live || !/^[\w#.~+/=-]{6,600}$/.test(c)) return false; live.write(c + '\r'); return true; }
function cancel() { if (!live) return; const p = live; live = null; try { p.kill(); } catch { /* already gone */ } }
module.exports = { INSTALL, install, login, loginSeen, code, cancel };
