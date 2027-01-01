'use strict';
// 실험 기능: features that ship in the app but stay off until their code is entered (설정 › 앱 › 기능). Only the SHA-256
// of a code is kept here, so reading the app does not give it away; what is switched on is remembered per computer in
// <userData>/lab.json. This keeps an unfinished feature out of everyone's way — it is not a security boundary.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

let CODES = { // sha256(code, trimmed and upper-cased) → feature
  'd5e721e6886bfb893421ed103061bc603a6e2b5748b1bdd8c84247104c5a568e': 'remote', // 원격 PC (src/machines.js · src/host.js)
  '63780921b4e3a8264976e6289c4c77c96f54bc593d0b0ff7b62574ef8988869f': 'team', // 협업 모드 (src/team.js · src/teammcp.js)
  'c830841e7e303432a827303d19f30ccc1955cf6f317f325e09229a252fa226f4': 'browser', // 브라우저 조작 (src/browserctl.js · src/ccmbrowser.js)
  'eb124cf6d42832ad0eeece6588fd4b727698cbd335c30d10972271e250f8323b': 'away', // 맡겨 두기 (src/away.js)
};
const NAMES = { away: '맡겨 두기 :: 자리를 비운 동안 세션이 정한 시간만큼 검토 · 개선 · 시험을 되풀이 (세션 탭 오른쪽 클릭)', skills: '스킬 보관함 :: CCMy 가 PC · 프로필마다 깔린 스킬을 보여 주고, 저장소 없는 스킬을 git 보관함에 올려 두고 설치 · 제거', workmap: '업무 건 :: 워크스페이스에서 WORKMAP.md 의 업무 건 (문서 폴더 · 소스) 과 그 세션', lead: 'CCMy 조율 협업 :: 조율 에이전트가 두 세션에 차례로 지시', remote: '원격 PC :: 다른 PC 의 세션을 이 앱에서 (설정 › 연결 › 원격 PC)', team: '협업 모드 :: 팀장 세션이 팀원 세션을 옆 창에 만들고 지시 (새 세션 › 실행 방식)', browser: '브라우저 조작 :: 세션의 Claude가 옆 브라우저 패널을 직접 열고 읽고 누름 (ccm-browser 명령 · 스킬)' };
// 코드 없이 설정에서 켜고 끄는 기능 :: 스킬 보관함 (src/skills.js) · CCMy 조율 협업 (coordinate_sessions) · 업무 건 (src/workmap.js)
const OPEN = ['skills', 'lead', 'workmap'];
let file = null, on = new Set();
const sha = (code) => crypto.createHash('sha256').update(String(code || '').trim().toUpperCase()).digest('hex');
const save = () => { if (file) try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify([...on])); } catch { /* on for this run only */ } };
function init(dir) { file = path.join(dir, 'lab.json'); try { on = new Set(JSON.parse(fs.readFileSync(file, 'utf8')).filter((f) => NAMES[f])); } catch { on = new Set(); } }
function unlock(code) { const f = CODES[sha(code)]; if (!f) return null; on.add(f); save(); return f; } // → the feature it switched on
function toggle(feature, yes) { if (!OPEN.includes(feature)) return false; if (yes) on.add(feature); else on.delete(feature); save(); return true; }
const options = () => OPEN.map((id) => ({ id, name: NAMES[id], on: on.has(id) }));
function lock(feature) { const had = on.delete(feature); save(); return had; }
const enabled = (feature) => on.has(feature);
const list = () => [...on].map((id) => ({ id, name: NAMES[id] || id, open: OPEN.includes(id) }));
module.exports = { init, unlock, lock, toggle, options, enabled, list, sha, setCodes: (c) => { CODES = c; } };
