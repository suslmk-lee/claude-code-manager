'use strict';
// 탭 가족의 순서 (app.js tabFamilies) :: 하위 세션 탭은 탭이 있는 맨 위 만든 세션 탭 바로 뒤로 (손자도 그 가족). free 밖의 탭 (나란히 보기
// 묶음에 든 것) 은 가족에 들지 않는다. 기록이 서로를 가리키면 (있어선 안 되지만) 그 둘은 가족 없이 제자리
(() => {
function familyOrder(tabs, makerOf, free) {
  const fam = new Map();
  const rootOf = (id) => { let r = null; for (let x = makerOf(id), seen = new Set([id]); x && !seen.has(x); seen.add(x), x = makerOf(x)) if (free.has(x)) r = x; return r; };
  for (const id of tabs) { const r = free.has(id) && rootOf(id); if (r) fam.set(r, [...(fam.get(r) || []), id]); }
  const loop = new Set([...fam.values()].flat());
  for (const r of [...fam.keys()]) if (loop.has(r)) fam.delete(r); // a root that is also someone's child: a loop, no true root
  const kid = new Set([...fam.values()].flat());
  return { fam, tabs: fam.size ? tabs.flatMap((id) => (kid.has(id) ? [] : [id, ...(fam.get(id) || [])])) : tabs };
}
const out = { familyOrder };
if (typeof module !== 'undefined') module.exports = out; else Object.assign(globalThis, out);
})();
