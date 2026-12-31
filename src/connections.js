'use strict';
// AI 연결 꾸러미 (docs/ai-connection-standard.md) :: 사용자가 고른 JSON 파일 하나 (아이콘 포함) 를 검사해 userData/connections/<id>.json 에 둔다.
// 꾸러미는 선언일 뿐 실행 코드가 아니다: 아는 항목만 남기고, 하나라도 틀리면 통째로 거절한다. 설치할 때마다 (읽을 때도) 같은 검사
const fs = require('fs'), path = require('path');

const RESERVED = new Set(['claude', 'codex', 'agy', 'default', 'bg', 'chat', 'team', 'solo', 'model', 'why', 'constructor']);
// 다른 프로그램을 돌려 주는 것들 :: 꾸러미의 인자가 곧 코드가 되므로 실행 파일로 받지 않는다
const RUNNERS = /^(sh|bash|zsh|fish|dash|ksh|csh|tcsh|cmd|powershell|pwsh|wscript|cscript|mshta|rundll32|python[\d.]*|node|deno|bun|npx|perl|ruby|php|lua|osascript|env|xargs|nohup|ssh|sudo|su|doas|curl|wget|open|start|eval|exec)(\.\w+)?$/i;
const bad = (why) => { throw new Error(`꾸러미를 읽을 수 없습니다 — ${why}`); };
const text = (v, name, max, need = true) => {
  if (v === undefined && !need) return undefined;
  if (typeof v !== 'string' || !v.trim() || v.length > max || /[\0-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(v)) bad(`${name} 은 ${max}자 이내의 한 줄 글이어야 합니다`);
  return v.trim();
};
// 인자 배열 · var: 이 배열에 꼭 한 번 있어야 하는 {값}
const args = (v, name, slot) => {
  if (v === undefined) return undefined;
  if (!Array.isArray(v) || v.length > 12 || v.some((a) => typeof a !== 'string' || !a || a.length > 200 || /[\0-\x1f\x7f]/.test(a))) bad(`${name} 은 글자 배열이어야 합니다`);
  const slots = v.flatMap((a) => a.match(/\{[^}]*\}/g) || []);
  if (slots.length !== (slot ? 1 : 0) || (slot && !v.includes(`{${slot}}`))) bad(slot ? `${name} 에는 "{${slot}}" 가 인자 하나로 한 번 있어야 합니다` : `${name} 에는 {값} 을 쓸 수 없습니다`);
  return [...v];
};
const PNG = 'data:image/png;base64,';
function icon(v) {
  if (typeof v !== 'string' || !v.startsWith(PNG) || !/^[A-Za-z0-9+/]+={0,2}$/.test(v.slice(PNG.length))) bad('icon 은 data:image/png;base64,… 여야 합니다');
  const b = Buffer.from(v.slice(PNG.length), 'base64');
  if (b.length > 64 * 1024) bad('아이콘은 64KB 이하여야 합니다');
  if (b.length < 24 || b.readUInt32BE(0) !== 0x89504e47 || b.toString('latin1', 12, 16) !== 'IHDR') bad('아이콘이 PNG 가 아닙니다');
  const w = b.readUInt32BE(16), h = b.readUInt32BE(20);
  if (w !== h || w < 64 || w > 512) bad(`아이콘은 64~512 의 정사각형이어야 합니다 (${w}×${h})`);
  return v;
}

function check(raw) {
  if (Buffer.byteLength(String(raw)) > 256 * 1024) bad('파일이 너무 큽니다 (256KB 까지)');
  let d; try { d = JSON.parse(String(raw).replace(/^\ufeff/, '')); } catch { bad('JSON 파일이 아닙니다'); }
  if (!d || typeof d !== 'object' || Array.isArray(d)) bad('JSON 객체가 아닙니다');
  if (d.api !== 1) bad(`이 CCM 이 아는 형식 (api 1) 이 아닙니다: ${JSON.stringify(d.api) ?? '없음'}`);
  if (typeof d.id !== 'string' || !/^[a-z][a-z0-9-]{1,31}$/.test(d.id)) bad('id 는 영문 소문자 · 숫자 · - 로 2~32자여야 합니다');
  if (RESERVED.has(d.id)) bad(`"${d.id}" 는 쓸 수 없는 id 입니다`);
  if (!['cli', 'claude-profile'].includes(d.kind)) bad('kind 는 cli 나 claude-profile 이어야 합니다');
  if (d.iconShape !== undefined && !['rounded', 'circle'].includes(d.iconShape)) bad('iconShape 는 rounded 나 circle 이어야 합니다');
  if (d.color !== undefined && !/^#[0-9a-f]{6}$/i.test(d.color)) bad('color 는 #rrggbb 여야 합니다');
  const out = { api: 1, id: d.id, kind: d.kind, name: text(d.name, 'name', 30), desc: text(d.desc, 'desc', 40), icon: icon(d.icon), iconShape: d.iconShape || 'rounded', color: d.color || '#7f8b99',
    help: { install: text(d.help?.install, 'help.install', 300, false), login: text(d.help?.login, 'help.login', 300, false) } };
  if (d.kind === 'claude-profile') return out;
  if (typeof d.bin !== 'string' || !/^[A-Za-z0-9][\w.-]{0,63}$/.test(d.bin)) bad('bin 은 실행 파일의 이름만 적습니다 (경로 · 명령 불가)');
  if (RUNNERS.test(d.bin)) bad(`"${d.bin}" 은 다른 프로그램을 실행하는 것이라 bin 으로 쓸 수 없습니다`);
  if (typeof d.home !== 'string' || !/^~\/\.[A-Za-z0-9][\w.-]{0,63}$/.test(d.home)) bad('home 은 ~/.이름 이어야 합니다');
  if (d.format !== 'ccm-session-1') bad('format 은 ccm-session-1 이어야 합니다');
  if (d.models !== undefined && (!Array.isArray(d.models) || d.models.length > 50 || d.models.some((m) => typeof m !== 'string' || !/^[A-Za-z0-9][\w.:/-]{0,63}$/.test(m)))) bad('models 는 모델 이름의 배열이어야 합니다');
  if (!d.start?.prompt || !d.resume) bad('start.prompt 와 resume 이 필요합니다');
  return { ...out, bin: d.bin, home: d.home, format: d.format, models: d.models || [],
    start: { base: args(d.start.base, 'start.base') || [], model: args(d.start.model, 'start.model', 'model'), prompt: args(d.start.prompt, 'start.prompt', 'prompt') },
    permissions: { ask: args(d.permissions?.ask, 'permissions.ask') || [], auto: args(d.permissions?.auto, 'permissions.auto') }, resume: args(d.resume, 'resume', 'id') };
}
// 설치하기 전에 사용자에게 보일 것 :: 무엇이 실행되고 어디를 읽는지
const summary = (c) => (c.kind === 'cli'
  ? [`실행하는 프로그램: ${c.bin}`, `시작: ${[c.bin, ...c.start.base, ...c.start.prompt].join(' ')}`, ...(c.permissions.auto ? [`묻지 않고 실행: ${[c.bin, ...c.permissions.auto].join(' ')}`] : []), `이어가기: ${[c.bin, ...c.resume].join(' ')}`, `대화를 읽는 곳: ${c.home}/sessions · ${c.home}/run`]
  : [`실행하는 프로그램: claude-${c.id} (없으면 claude)`, `설정 · 대화 폴더: ~/.claude-${c.id}`]).join('\n');

// CCM 에 든 Codex · agy :: 처음에는 꺼져 있고 설정 › AI 연결 에서 켠다 (<userData>/ai.json). Claude 는 늘 켜짐
const BUILTINS = ['codex', 'agy'];
let dir = null, all = [], aiFile = null, on = new Set();
const enabled = (id) => !BUILTINS.includes(id) || on.has(id);
function toggle(id, yes) { if (!BUILTINS.includes(id)) return; if (yes) on.add(id); else on.delete(id); fs.writeFileSync(aiFile, JSON.stringify([...on])); }
function init(userData) {
  aiFile = path.join(userData, 'ai.json'); on = new Set(); try { on = new Set(JSON.parse(fs.readFileSync(aiFile, 'utf8')).filter((x) => BUILTINS.includes(x))); } catch { /* 켠 적 없음 */ }
  dir = path.join(userData, 'connections'); all = [];
  let names = []; try { names = fs.readdirSync(dir).filter((n) => n.endsWith('.json')).sort(); } catch { /* 아직 없음 */ }
  for (const n of names) { try { const c = check(fs.readFileSync(path.join(dir, n), 'utf8')); if (`${c.id}.json` === n) all.push(c); } catch (e) { console.warn(`AI 연결 ${n}: ${e.message}`); } } // 틀린 것만 뺀다
  return all;
}
function add(c) {
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, `${c.id}.json`), t = `${f}.tmp`; fs.writeFileSync(t, JSON.stringify(c, null, 2)); fs.renameSync(t, f);
  all = [...all.filter((x) => x.id !== c.id), c]; return all;
}
function remove(id) { if (all.some((x) => x.id === id)) { fs.rmSync(path.join(dir, `${id}.json`), { force: true }); all = all.filter((x) => x.id !== id); } return all; }
module.exports = { BUILTINS, enabled, toggle, enabledList: () => [...on], check, summary, init, add, remove, list: () => all, get: (id) => all.find((c) => c.id === id) || null };
