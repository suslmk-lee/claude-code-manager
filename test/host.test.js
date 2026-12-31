'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');

// src/host.js: what another PC can ask this one over ssh — only the listed data.js calls, answered line by line
test('원격 PC host: JSON-lines RPC answers allowed calls and refuses everything else', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'host-'));
  try {
    const p = spawn(process.execPath, [path.join(__dirname, '..', 'src', 'host.js')], { env: { ...process.env, HOME: dir, CLAUDE_CONFIG_DIR: path.join(dir, '.claude') } });
    const got = new Map();
    let buf = '';
    p.stdout.on('data', (d) => { buf += d; for (let i; (i = buf.indexOf('\n')) !== -1; buf = buf.slice(i + 1)) { const m = JSON.parse(buf.slice(0, i)); got.set(m.id, m); } });
    const reqs = [
      { id: 1, fn: 'transcript', args: ['not-a-uuid'] }, // allowed: a bad id is just "not found"
      { id: 2, fn: 'writeMemory', args: ['/tmp/x', 'y'] }, // a real data.js export, but not for other PCs
      { id: 3, fn: 'constructor', args: [] },
      { id: 4, fn: 'transcript', args: 'x' },
      { id: 5, fn: 'watch', args: ['not-a-uuid'] },
      { id: 6, fn: 'putShot', args: ['../../my shot.png', Buffer.from('PNG').toString('base64')] }, // a screenshot pasted on the other PC
      { id: 7, fn: 'putShot', args: ['evil.sh', 'eA=='] },
      { id: 8, fn: 'dirs', args: ['~/pick/'] }, { id: 9, fn: 'dirs', args: ['~/nope'] }, { id: 10, fn: 'dirs', args: ['pick'] }, { id: 11, fn: 'dirs', args: [''] }, // 새 세션 › 폴더 고르기
    ];
    for (const d of ['b', 'a 가', '.hid']) fs.mkdirSync(path.join(dir, 'pick', d), { recursive: true });
    fs.writeFileSync(path.join(dir, 'pick', 'file'), '');
    const old = path.join(dir, '.ccm-host', 'shots', 'old.png'); // a day old: cleared on the next one
    fs.mkdirSync(path.dirname(old), { recursive: true }); fs.writeFileSync(old, 'x'); fs.utimesSync(old, new Date(Date.now() - 2 * 86400000), new Date(Date.now() - 2 * 86400000));
    p.stdin.write(reqs.map((r) => JSON.stringify(r)).join('\n') + '\nnot json\n');
    const t0 = Date.now();
    while (got.size < reqs.length && Date.now() - t0 < 10000) await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual(got.get(1), { id: 1, ok: true, result: null });
    assert.match(got.get(2).error, /unknown fn/); assert.equal(got.get(2).ok, false);
    assert.match(got.get(3).error, /unknown fn/);
    assert.match(got.get(4).error, /bad args/);
    assert.deepEqual(got.get(5), { id: 5, ok: true, result: false });
    assert.match(got.get(6).result, new RegExp(`^${path.join(dir, '.ccm-host', 'shots')}/\\d+-my_shot\\.png$`)); // its folder only, the name cleaned
    assert.equal(fs.readFileSync(got.get(6).result, 'utf8'), 'PNG'); assert.ok(!fs.existsSync(old));
    assert.match(got.get(7).error, /not an image/);
    const pick = path.join(dir, 'pick');
    assert.deepEqual(got.get(8).result, { dir: pick, home: dir, up: dir, list: [{ name: 'a 가', dir: path.join(pick, 'a 가') }, { name: 'b', dir: path.join(pick, 'b') }] }); // folders only, no hidden ones
    assert.equal(got.get(9).result.missing, true); assert.equal(got.get(10).result.missing, true); assert.equal(got.get(11).result.dir, dir);
    const code = await new Promise((r) => { p.on('exit', r); p.stdin.end(); }); // the ssh side closed: host ends
    assert.equal(code, 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ccm-show on a remote PC: the host of the CCM connected over ssh listens in ~/.ccm-host/show, writes the skill into each
// profile, and sends a session's files up the line as {ev:'show'} (an HTML's sibling files keep their relative paths)
test('원격 PC host: ccm-show sends the files up as an event', { skip: process.platform === 'win32' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'host-')), env = { ...process.env, HOME: dir, CLAUDE_CONFIG_DIR: path.join(dir, '.claude') };
  const work = path.join(dir, 'work');
  fs.mkdirSync(path.join(work, 'img'), { recursive: true });
  fs.writeFileSync(path.join(work, 'a.html'), '<img src="img/b.png">'); fs.writeFileSync(path.join(work, 'img', 'b.png'), 'png');
  try {
    const p = spawn(process.execPath, [path.join(__dirname, '..', 'src', 'host.js')], { env });
    const evs = [];
    let buf = '';
    p.stdout.on('data', (d) => { buf += d; for (let i; (i = buf.indexOf('\n')) !== -1; buf = buf.slice(i + 1)) evs.push(JSON.parse(buf.slice(0, i))); });
    const sock = path.join(dir, '.ccm-host', 'show', `pc-${p.pid}.sock`), bin = path.join(dir, '.claude', 'skills', 'ccm-show', 'ccm-show');
    for (const t0 = Date.now(); !(fs.existsSync(sock) && fs.existsSync(bin)) && Date.now() - t0 < 10000;) await new Promise((r) => setTimeout(r, 50));
    assert.ok(fs.readFileSync(bin, 'utf8').includes(path.join(__dirname, '..', 'src', 'ccmshow.js')));
    const r = await new Promise((res) => { const c = spawn(bin, ['a.html', 'img/b.png'], { cwd: work, env: { ...env, CLAUDE_CODE_SESSION_ID: 'sess-9' } }); let out = ''; c.stdout.on('data', (d) => { out += d; }); c.on('close', (code) => res({ code, out })); });
    assert.equal(r.code, 0); assert.match(r.out, /다른 PC 의 CCM 으로 보냈습니다.*a\.html/);
    const ev = evs.find((e) => e.ev === 'show');
    assert.equal(ev.sessionId, 'sess-9');
    assert.deepEqual(ev.files.map((f) => [f.name, Buffer.from(f.data, 'base64').toString()]), [['a.html', '<img src="img/b.png">'], [path.join('img', 'b.png'), 'png']]);
    // ccm-send from a session here: up the line as {ev:'msg'}, the CCM answers with msgDone, the command prints that answer
    const send = path.join(dir, '.claude', 'skills', 'ccm-send', 'ccm-send');
    const sent = new Promise((res) => { const c = spawn(send, ['@ mate', '알림', '고쳐'], { env: { ...env, CLAUDE_CODE_SESSION_ID: 'sess-9' } }); let out = ''; c.stdout.on('data', (d) => { out += d; }); c.on('close', (code) => res({ code, out })); });
    let msg; for (const t0 = Date.now(); !(msg = evs.find((e) => e.ev === 'msg')) && Date.now() - t0 < 10000;) await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual([msg.me, msg.args], ['sess-9', { to: '@ mate', text: '알림 고쳐' }]);
    p.stdin.write(JSON.stringify({ id: 7, fn: 'msgDone', args: [msg.id, { text: '보냄: mate (aaaa1111)' }] }) + '\n');
    assert.deepEqual(await sent, { code: 0, out: '보냄: mate (aaaa1111)\n' });
    // ccm-send new from here: its folder (on this PC) and options go up too, or the CCM takes the name for a session to send to
    const made = new Promise((res) => { const c = spawn(send, ['new', '--model', 'opus', '--why', '설계', '--solo', work, 'api', '로그인'], { env: { ...env, CLAUDE_CODE_SESSION_ID: 'sess-9' } }); c.on('close', res); });
    let nw; for (const t0 = Date.now(); !(nw = evs.find((e) => e.ev === 'msg' && e.args.cwd)) && Date.now() - t0 < 10000;) await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual(nw.args, { to: 'api', text: '로그인', cwd: work, model: 'opus', why: '설계', solo: true });
    p.stdin.write(JSON.stringify({ id: 8, fn: 'msgDone', args: [nw.id, { text: '만듦' }] }) + '\n');
    assert.equal(await made, 0);
    // ccm-send plan from here: the whole plan goes up (the CCM's window shows it)
    const planned = new Promise((res) => { const c = spawn(send, ['plan', JSON.stringify({ sessions: [{ name: 'a', dir: work, task: '일' }] })], { env: { ...env, CLAUDE_CODE_SESSION_ID: 'sess-9' } }); c.on('close', res); });
    let pl; for (const t0 = Date.now(); !(pl = evs.find((e) => e.ev === 'msg' && e.args.plan)) && Date.now() - t0 < 10000;) await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual([Object.keys(pl.args), pl.args.plan.sessions[0].name, pl.args.plan.sessions[0].dir], [['plan'], 'a', work]);
    p.stdin.write(JSON.stringify({ id: 10, fn: 'msgDone', args: [pl.id, { text: '띄움' }] }) + '\n');
    assert.equal(await planned, 0);
    // ccm-send stop from here: the act and its reason go up (the CCM checks who made the session)
    const halted = new Promise((res) => { const c = spawn(send, ['stop', 'f3cb3828', '다른', '모델로', '넘어감'], { env: { ...env, CLAUDE_CODE_SESSION_ID: 'sess-9' } }); c.on('close', res); });
    let st; for (const t0 = Date.now(); !(st = evs.find((e) => e.ev === 'msg' && e.args.act)) && Date.now() - t0 < 10000;) await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual(st.args, { to: 'f3cb3828', text: '다른 모델로 넘어감', act: 'stop' });
    p.stdin.write(JSON.stringify({ id: 9, fn: 'msgDone', args: [st.id, { text: '멈춤' }] }) + '\n');
    assert.equal(await halted, 0);
    const kept = new Promise((res) => { const c = spawn(send, ['remove', 'f3cb3828'], { env: { ...env, CLAUDE_CODE_SESSION_ID: 'sess-9' } }); c.on('close', res); });
    let rm; for (const t0 = Date.now(); !(rm = evs.find((e) => e.ev === 'msg' && e.args.act === 'remove')) && Date.now() - t0 < 10000;) await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual(rm.args, { to: 'f3cb3828', text: '', act: 'remove' });
    p.stdin.write(JSON.stringify({ id: 10, fn: 'msgDone', args: [rm.id, { text: '보관' }] }) + '\n');
    assert.equal(await kept, 0);
    // this PC's own CCM takes them away (its own copy over ours, removed with its hook when its features go off): the host puts them back
    const settings = path.join(dir, '.claude', 'settings.json'), hooked = () => fs.existsSync(settings) && fs.readFileSync(settings, 'utf8').includes('ccm-inbox');
    fs.writeFileSync(settings, '{}'); fs.rmSync(path.dirname(send), { recursive: true }); fs.rmSync(path.dirname(bin), { recursive: true });
    for (const t0 = Date.now(); !(fs.existsSync(send) && fs.existsSync(bin) && hooked()) && Date.now() - t0 < 5000;) await new Promise((r) => setTimeout(r, 50));
    assert.ok(fs.readFileSync(send, 'utf8').includes(path.join(__dirname, '..', 'src', 'ccmsend.js')) && fs.existsSync(bin) && hooked());
    await new Promise((r) => { p.on('exit', r); p.stdin.end(); });
    assert.ok(!fs.existsSync(sock)); // gone with the connection
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('원격 PC machines: validates what is registered and routes only @pc profiles', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'machines-'));
  const machines = require('../src/machines');
  try {
    machines.init(dir, {});
    machines.start(); // nothing registered: no ssh is started
    assert.deepEqual([machines.byProfile('@mini').name, machines.byProfile('@mini').profile], ['mini', 'default']);
    assert.equal(machines.byProfile('@mini/work').profile, 'work');
    for (const p of ['default', 'work', '@bad name', '@x/y z', undefined]) assert.equal(machines.byProfile(p), null);
    assert.equal(machines.ptySpec('default', ['attach', 'abcd1234']), null);
    assert.throws(() => machines.ptySpec('@mini', ['attach', 'abcd1234']), /연결되어 있지 않습니다/);
    machines.stop();
    assert.equal(machines.byProfile('@mini'), null); // feature off: everything stays local
    assert.throws(() => machines.add({ name: 'mini', target: '-oProxyCommand=touch /tmp/x' }), /주소/);
    assert.throws(() => machines.add({ name: 'mini', target: 'me@host; rm -rf ~' }), /주소/);
    assert.throws(() => machines.add({ name: 'a b', target: 'me@host' }), /이름/);
    machines.add({ name: 'mini', target: 'me@mac-mini.local' });
    assert.throws(() => machines.add({ name: 'mini', target: 'me@other' }), /같은 이름/);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'machines.json'), 'utf8')), [{ name: 'mini', target: 'me@mac-mini.local' }]);
    // 주소 바꾸기: same name, new address, same checks as add
    assert.throws(() => machines.retarget('mini', '-oProxyCommand=x'), /주소/);
    assert.throws(() => machines.retarget('nope', 'me@x'), /등록되지 않은/);
    assert.equal(machines.retarget('mini', ' me@mini.tail1234.ts.net ')[0].target, 'me@mini.tail1234.ts.net');
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'machines.json'), 'utf8')), [{ name: 'mini', target: 'me@mini.tail1234.ts.net' }]);
    // several addresses: the first is the PC's, the rest are tried after it
    assert.deepEqual(machines.retarget('mini', 'me@mini.local, me@100.64.0.9,me@mini.local')[0].alts, ['me@100.64.0.9']);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'machines.json'), 'utf8')), [{ name: 'mini', target: 'me@mini.local', alts: ['me@100.64.0.9'] }]);
    for (const bad of ['me@a, -oProxyCommand=x', ' , ', 'a,b,c,d,e,f']) assert.throws(() => machines.retarget('mini', bad), /주소/);
    assert.deepEqual(machines.remove('mini'), []);
  } finally { machines.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('host bundle: every local require of an uploaded file is uploaded too', () => {
  const fs = require('fs'), path = require('path'), src = path.join(__dirname, '..', 'src');
  const list = JSON.parse(fs.readFileSync(path.join(src, 'machines.js'), 'utf8').match(/const BUNDLE = (\[[^\]]*\])/)[1].replace(/'/g, '"'));
  for (const f of list) for (const [, r] of fs.readFileSync(path.join(src, f), 'utf8').matchAll(/require\('\.\/([\w-]+)'\)/g)) assert.ok(list.includes(r + '.js'), `${f} → ${r}.js 가 BUNDLE 에 없음`);
});

test('원격 PC: an address that does not answer gives way to the next, held to the same host key; the Tailscale address is learned', { skip: process.platform === 'win32' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'routes-')), log = path.join(dir, 'log'), ssh = path.join(dir, 'ssh'), machines = require('../src/machines');
  // a stand-in ssh: a.local never answers, wrong.local is another PC, anything else runs the command here
  fs.writeFileSync(ssh, `#!/bin/sh
for a; do prev="$last"; last="$a"; done
[ "$1" = -G ] && { echo "hostname a.local"; echo "port 2222"; exit 0; }
echo "$*" | cut -c1-600 >> "${log}"
case "$prev" in
  me@a.local) echo "ssh: Could not resolve hostname a.local" >&2; exit 255;;
  me@wrong.local) echo "Host key verification failed." >&2; exit 255;;
esac
case "$last" in
  *host.js*exec*|*exec*host.js*) while read -r l; do id=$(echo "$l" | sed 's/.*"id":\\([0-9]*\\).*/\\1/'); echo "{\\"id\\":$id,\\"ok\\":true,\\"result\\":{\\"user\\":\\"me\\",\\"path\\":\\"/bin\\",\\"claude\\":\\"claude\\",\\"clis\\":{\\"codex\\":\\"/r/codex\\"},\\"profiles\\":[],\\"tailscale\\":\\"100.64.0.7\\"}}"; done;;
  *stamp*2*) echo /usr/bin/node; echo;;
  *) cat > /dev/null;;
esac
`, { mode: 0o755 });
  const until = async (f) => { for (const t0 = Date.now(); !f() && Date.now() - t0 < 15000;) await new Promise((r) => setTimeout(r, 30)); return machines.list()[0]; };
  try {
    machines.init(dir, { ssh }); machines.start();
    machines.add({ name: 'air', target: 'me@a.local, me@b.lan' });
    let m = await until(() => machines.list()[0].status === 'online');
    assert.deepEqual([m.status, m.at, m.alts], ['online', 'me@b.lan', ['me@b.lan', 'me@100.64.0.7']]);
    const calls = fs.readFileSync(log, 'utf8').split('\n').filter((l) => /me@/.test(l));
    assert.match(calls[0], /me@a\.local/); assert.doesNotMatch(calls[0], /HostKeyAlias/);
    assert.ok(calls.slice(1).every((l) => /HostKeyAlias=\[a\.local\]:2222 (-tt )?me@b\.lan/.test(l)));
    const spec = machines.ptySpec('@air', ['attach', 'x']).args; // the terminal takes the same way
    assert.ok(spec.includes('HostKeyAlias=[a.local]:2222') && spec.at(-2) === 'me@b.lan');
    assert.match(machines.ptySpec('@air/codex', ['resume', 'x'], '/w').args.at(-1), /'?\/r\/codex'? '?resume/); // that PC's Codex, not its Claude
    assert.doesNotMatch(machines.ptySpec('@air/codex', [], '/w', true).args.at(-1), /codex/); // the 셸 panel stays a shell
    assert.throws(() => machines.ptySpec('@air/agy', ['--conversation', 'x']), /agy 실행 파일/);
    machines.retarget('air', 'me@a.local, me@wrong.local');
    m = await until(() => machines.list()[0].status === 'error');
    assert.match(m.error, /다른 PC/); assert.equal(m.at, '');
  } finally { machines.remove('air'); machines.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Tailscale peers: Macs and Linux PCs only, those that are on first', () => {
  const { tailPeers } = require('../src/machines');
  const peer = (HostName, OS, Online, ip) => ({ HostName, OS, Online, DNSName: `${HostName}.Tail1.ts.net.`, TailscaleIPs: [ip, 'fd7a::1'] });
  const t = tailPeers(JSON.stringify({ BackendState: 'Running', Peer: { a: peer('off', 'linux', false, '100.64.0.1'), b: peer('air', 'macOS', true, '100.100.1.2'), c: peer('phone', 'iOS', true, '100.64.0.3') } }));
  assert.deepEqual(t.peers.map((p) => [p.name, p.dns, p.ip, p.online]), [['air', 'air.tail1.ts.net', '100.100.1.2', true], ['off', 'off.tail1.ts.net', '100.64.0.1', false]]);
  assert.deepEqual([tailPeers('{"BackendState":"Stopped"}').state, tailPeers('').state], ['off', 'missing']);
});
