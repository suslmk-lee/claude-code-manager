'use strict';
// ccm-show 로 띄운 파일의 기록 (폰 원격, remote.js) :: 폰의 세션 상세에 끼우고, 폰이 누르면 그 그림을 올린다.
// 띄우기에 성공한 것만, 세션마다 최근 20개. 대화의 Bash 글에서 경로를 뽑지 않는다 (변수 · 반복문이면 틀리고, 띄운 적 없는 파일이 나갈 수 있음)
// shortcut: 원격 PC 의 세션이 띄운 파일은 userData/shown 의 사본이라 CCM 을 다시 켜면 없어진다 (폰에는 「파일이 지워졌습니다」), 남겨야 하면 그 폴더를 비우는 때를 바꾼다
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const KEEP = 20, SESSIONS = 200, MAX = 900 * 1024; // MAX :: 서버 앞 nginx 의 기본 1MB 안쪽
let file = null, all = {}; // sessionId → [{ id, file, at }]
function init(f) { file = f; try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); all = j && typeof j === 'object' && !Array.isArray(j) ? j : {}; } catch { all = {}; } }
function add(sessionId, f) {
  const l = [...list(sessionId), { id: crypto.randomBytes(8).toString('hex'), file: String(f), at: Date.now() }].slice(-KEEP);
  delete all[sessionId]; all[sessionId] = l; // 방금 띄운 세션이 맨 뒤 :: 오래된 세션부터 버림
  for (const k of Object.keys(all).slice(0, -SESSIONS)) delete all[k];
  if (file) try { fs.writeFileSync(file + '.tmp', JSON.stringify(all), { mode: 0o600 }); fs.renameSync(file + '.tmp', file); } catch { /* 띄우기는 됐으니 이번 실행 동안만 기억 */ }
}
const list = (sessionId) => (Object.hasOwn(all, sessionId) && Array.isArray(all[sessionId]) ? all[sessionId] : []);
// CCMy 알림에 작게 붙일 그림: since 뒤에 띄운 것, 같은 파일은 마지막 것만, 최근 3장 (nativeImage 가 읽는 PNG · JPEG)
const recent = (sessionId, since) => list(sessionId).filter((x, i, l) => x.at > since && /\.(png|jpe?g)$/i.test(x.file) && !l.slice(i + 1).some((y) => y.file === x.file)).slice(-3).map((x) => ({ id: x.id, name: path.basename(x.file) }));

// 확장자가 아니라 내용으로 :: 이름만 그림인 파일은 올리지 않는다
const typeOf = (b) => (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? 'image/png' : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? 'image/jpeg'
  : /^GIF8[79]a/.test(b.toString('latin1', 0, 6)) ? 'image/gif' : b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' ? 'image/webp' : null);
// 폰에 올릴 그림 { type, data } (900KB 이하). 못 올리면 사용자가 읽을 한 줄로 던진다. nativeImage 는 PNG · JPEG 만 읽는다
async function picture(f, nativeImage) {
  let data;
  try { data = await fs.promises.readFile(f); } catch (e) { throw new Error(e.code === 'ENOENT' ? '파일이 지워졌습니다' : '파일을 읽지 못했습니다'); }
  const type = typeOf(data);
  if (!type) throw new Error('그림 파일이 아닙니다');
  if (data.length <= MAX) return { type, data };
  let img = nativeImage.createFromBuffer(data);
  if (img.isEmpty()) throw new Error('그림이 너무 크고 이 형식은 줄이지 못합니다. PC 에서 봐 주세요');
  const { width, height } = img.getSize();
  if (type === 'image/png') { // JPEG 에는 투명이 없어 검게 된다 → 흰 바탕을 깐다 (색은 투명도가 이미 곱해져 있음)
    const px = img.toBitmap(); let clear = false;
    for (let i = 3; i < px.length; i += 4) if (px[i] < 255) { const w = 255 - px[i]; px[i - 3] += w; px[i - 2] += w; px[i - 1] += w; px[i] = 255; clear = true; }
    if (clear) img = nativeImage.createFromBitmap(px, { width, height });
  }
  // 글자가 읽히게 크기는 되도록 그대로 두고 화질부터 낮춘다
  for (let k = 1; k > 0.05; k *= 0.8) {
    const at = k === 1 ? img : img.resize({ width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)), quality: 'best' });
    for (const q of [85, 70]) { const out = at.toJPEG(q); if (out.length && out.length <= MAX) return { type: 'image/jpeg', data: out }; }
  }
  throw new Error('그림을 줄이지 못했습니다. PC 에서 봐 주세요');
}
module.exports = { init, add, list, recent, picture, MAX, KEEP };
