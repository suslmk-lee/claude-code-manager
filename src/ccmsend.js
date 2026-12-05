'use strict';
// ccm-send: a Claude session types a message into another session this CCM shows — one on a 원격 PC too (main.js
// sendFromSession, through that session's attach). Claude Code's own session messaging sees only its own PC; this goes
// through the app. The wrapper next to the skill runs `ELECTRON_RUN_AS_NODE=1 <CCM binary> ccm-send.js <team socket> …`;
// the sender is known by CLAUDE_CODE_SESSION_ID. Installed while the team socket is up (실험 기능 협업 모드 or 브라우저 조작).
const net = require('net');
const fs = require('fs');
const path = require('path');

const SKILL = (name, bin) => `---
name: ${name}
description: CCM(Claude Code Manager) 에 보이는 다른 Claude Code 세션에 메시지(지시 · 질문 · 결과)를 보낸다 — 다른 PC(원격 PC)의 세션에도. Claude Code 의 세션 목록에 없는 세션(이름 앞에 @ 가 붙은 원격 세션 등)에 보낼 때 이것을 쓴다.
---

# ccm-send

- 받을 수 있는 세션 보기: \`"${bin}" list\`
- 보내기: \`"${bin}" <세션 이름 또는 짧은 id> <메시지>\` — 메시지를 안 주면 표준입력 (긴 글은 heredoc)

받는 세션의 입력 칸에 \`[보낸 세션 → 받는 세션] 메시지\` 로 들어가 그 세션이 바로 읽습니다.
받는 세션은 백그라운드로 실행 중이어야 합니다 (list 에 나오는 세션). 이름이 겹치면 짧은 id 로 보냅니다.
사용자가 보내라고 한 것만 보내고, 보낸 뒤에는 누구에게 무엇을 보냈는지 사용자에게 짧게 말합니다.
`;
function install({ profiles, userData, sock, name }) {
  if (process.platform === 'win32') return; // shortcut: sh wrapper only; add a .cmd like ccm-browser's if CCM runs on Windows
  const js = path.join(userData, 'ccm-send.js'), src = fs.readFileSync(__filename, 'utf8');
  let old = null; try { old = fs.readFileSync(js, 'utf8'); } catch { /* first run */ }
  if (old !== src) fs.writeFileSync(js, src);
  const sq = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;
  for (const p of profiles) {
    try {
      const d = path.join(p.dir, 'skills', name), bin = path.join(d, 'ccm-send');
      fs.mkdirSync(d, { recursive: true });
      fs.writeFileSync(bin, `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec ${sq(process.execPath)} ${sq(js)} ${sq(sock)} "$@"\n`);
      fs.chmodSync(bin, 0o755);
      fs.writeFileSync(path.join(d, 'SKILL.md'), SKILL(name, bin));
    } catch { /* a profile folder we cannot write: the others still get it */ }
  }
}
function uninstall({ profiles, name }) { for (const p of profiles) try { fs.rmSync(path.join(p.dir, 'skills', name), { recursive: true, force: true }); } catch { /* gone */ } }

// which session `to` names, among all the app shows (this PC's and the 원격 PCs'): { text } for list · { error } ·
// { target, text: what to type, sent: the answer }. Only running background sessions can take it (it goes in through attach)
function resolve(all, me, { to, text, list }) {
  const at = (s) => (s.machine ? ` @${s.machine}` : ''), line = (s) => `${s.short}  ${s.name}${at(s)} — ${s.cwd || ''}`;
  const open = all.filter((s) => s.live && s.kind === 'background' && s.sessionId !== me);
  if (list) return { text: open.map(line).join('\n') || '(받을 수 있는 세션 없음 · 백그라운드로 실행 중인 세션만 받습니다)' };
  const want = String(to || '').replace(/^@\s*/, '').trim(), body = String(text || '').trim();
  if (!want || !body) return { error: '받을 세션과 메시지가 필요합니다.' };
  const named = all.filter((s) => s.sessionId !== me && (s.short === want || s.name === want || (s.machine && `${s.name}@${s.machine}` === want)));
  const hits = named.filter((s) => open.includes(s));
  if (!hits.length) return { error: named.length ? `${named[0].name}${at(named[0])} 는 백그라운드로 실행 중이 아니라 받을 수 없습니다 (꺼졌거나 일반 터미널 세션).` : `"${want}" 세션이 없습니다. ccm-send list 로 받을 수 있는 세션을 보세요.` };
  if (hits.length > 1) return { error: `"${want}" 이름의 세션이 여럿입니다. 짧은 id 나 이름@PC 로 보내세요:\n${hits.map(line).join('\n')}` };
  const t = hits[0], from = all.find((s) => s.sessionId === me)?.name || String(me).slice(0, 8);
  return { target: t, text: `[${from} → ${t.name}] ${body}`, sent: `보냄: ${t.name}${at(t)} (${t.short})` };
}

function main() {
  const [sock, to, ...rest] = process.argv.slice(2);
  const done = (text, code) => { process[code ? 'stderr' : 'stdout'].write(String(text).replace(/\n?$/, '\n')); process.exit(code); };
  if (!to || /^(-h|--help|help)$/.test(to)) done('ccm-send list  —  받을 수 있는 세션\nccm-send <세션 이름 또는 짧은 id> <메시지>  —  메시지가 없으면 표준입력', 0);
  const me = process.env.CLAUDE_CODE_SESSION_ID;
  if (!me) done('CLAUDE_CODE_SESSION_ID 가 없습니다. CCM 에서 보는 Claude Code 세션에서만 쓸 수 있습니다.', 1);
  const list = to === 'list' && !rest.length;
  const text = list ? '' : (rest.length ? rest.join(' ') : fs.readFileSync(0, 'utf8')).trim();
  if (!list && !text) done('보낼 메시지가 없습니다.', 1);
  const c = net.connect(sock);
  let buf = '';
  c.setEncoding('utf8');
  c.setTimeout(60000, () => done('CCM 이 1분 안에 답하지 않았습니다.', 1));
  c.on('connect', () => c.write(JSON.stringify({ me, fn: 'msg', args: list ? { list: true } : { to, text } }) + '\n'));
  c.on('data', (d) => { buf += d; });
  c.on('end', () => { let r = null; try { r = JSON.parse(buf); } catch { done('CCM 의 답을 읽지 못했습니다.', 1); } if (r.error) done(r.error, 1); done(r.text || '', 0); });
  c.on('error', () => done('CCM 에 닿지 않습니다. CCM 앱이 켜져 있고 설정 › 실험 기능에서 「협업 모드」나 「브라우저 조작」이 켜져 있는지 확인하세요.', 1));
}

if (require.main === module) main();
module.exports = { install, uninstall, resolve };
