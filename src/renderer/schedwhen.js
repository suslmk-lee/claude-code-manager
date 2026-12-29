'use strict';
// 예약의 때 :: 다음 실행 시각과 그 말. 창 (sched.js) 과 본체 (src/schedule.js) 가 함께 쓴다.
// when: { kind: once · daily · weekdays · weekly · monthly, time 'HH:MM', date 'YYYY-MM-DD' (once), dow 0–6 (weekly), day 1–31 (monthly; 짧은 달은 말일) }
const SW_DOW = ['일', '월', '화', '수', '목', '금', '토'];
const swPad = (n) => String(n).padStart(2, '0');
const swClock = (t) => { const d = new Date(t); return `${swPad(d.getHours())}:${swPad(d.getMinutes())}`; };
const swDays = (a, b) => Math.round((new Date(new Date(a).toDateString()) - new Date(new Date(b).toDateString())) / 864e5);
// the first time after from, or null (a one-time run already past)
function swNext(w, from = Date.now()) {
  const [h, m] = w.time.split(':').map(Number), f = new Date(from);
  if (w.kind === 'once') { const [y, mo, d] = w.date.split('-').map(Number), t = +new Date(y, mo - 1, d, h, m); return t > from ? t : null; }
  for (let i = 0; i < 63; i++) { // two months always hold one of any kind
    const d = new Date(f.getFullYear(), f.getMonth(), f.getDate() + i, h, m), last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    if (+d <= from) continue;
    if (w.kind === 'daily' || (w.kind === 'weekdays' && d.getDay() % 6) || (w.kind === 'weekly' && d.getDay() === w.dow) || (w.kind === 'monthly' && d.getDate() === Math.min(w.day, last))) return +d;
  }
  return null;
}
const swSay = (w) => `${{ once: `${Number(w.date?.slice(5, 7))}/${Number(w.date?.slice(8))} 한 번`, daily: '매일', weekdays: '평일', weekly: `매주 ${SW_DOW[w.dow]}`, monthly: `매월 ${w.day}일` }[w.kind]} ${w.time}`;
const swDay = (t, now = Date.now()) => { const d = new Date(t), n = swDays(t, now); return { 0: '오늘', 1: '내일', '-1': '어제' }[n] || `${d.getMonth() + 1}/${d.getDate()} (${SW_DOW[d.getDay()]})`; };
const swAt = (t, now) => `${swDay(t, now)} ${swClock(t)}`;
if (typeof module !== 'undefined') module.exports = { swNext, swSay, swAt };
