// 플러그인 (설정 › 플러그인) :: 이 PC 에 등록된 마켓플레이스의 플러그인을 프로필마다 설치 · 업데이트.
// 설치 · 업데이트는 `claude plugin …` 으로만 한다 (QuantumMate 팀앱과 같은 명령이라 어느 쪽에서 설치해도 결과가 같다).
// 최신 버전은 마켓 폴더(installLocation)의 marketplace.json · 각 plugin.json 에서 읽는다: `plugin list --available` 은
// 설치된 플러그인을 빼고 주며 공식 디렉터리까지 수천 개라 느리다.
const fs = require('fs')
const path = require('path')
const data = require('./data')

const NAME = /^[a-z0-9][a-z0-9._-]{0,63}$/i
// git 이 자격 증명을 물으며 멈추지 않게 (PC 의 git 자격 증명 · ssh 키는 그대로 쓴다)
const NO_PROMPT = { GIT_TERMINAL_PROMPT: '0', GIT_SSH_COMMAND: 'ssh -o BatchMode=yes -o ConnectTimeout=15' }

function checkProfile(id) {
  const p = data.profiles().find((x) => x.id === (id || 'default'))
  if (!p) throw new Error(`프로필이 없습니다: ${id}`)
  return p.id
}
async function cli(profile, args, timeout = 120000) {
  const r = await data.claude(['plugin', ...args], { profile, env: NO_PROMPT, timeout })
  if (r.code) throw new Error((r.stderr || r.stdout).trim().split('\n').slice(-4).join(' · ') || `claude plugin ${args[0]} 실패`)
  return r.stdout
}
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch { return null } }

// a.b.c 비교 (숫자 아닌 부분은 문자열로)
function newer(a, b) {
  const x = String(a).split(/[.+-]/), y = String(b).split(/[.+-]/)
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const p = x[i] ?? '0', q = y[i] ?? '0'
    if (p === q) continue
    return /^\d+$/.test(p) && /^\d+$/.test(q) ? Number(p) > Number(q) : p > q
  }
  return false
}

// 마켓 폴더의 목록 :: [{ name, description, version, category, author, homepage }] (version 은 marketplace.json 에 없으면 그 플러그인 폴더의 plugin.json)
function catalog(dir) {
  const m = readJson(path.join(dir, '.claude-plugin', 'marketplace.json'))
  return (m?.plugins || []).filter((p) => NAME.test(p.name || '')).map((p) => {
    let version = p.version || null
    if (!version && typeof p.source === 'string' && p.source.startsWith('./')) {
      const src = path.resolve(dir, p.source), root = path.resolve(dir) // './' :: the marketplace repo is the plugin
      if (src === root || src.startsWith(root + path.sep)) version = readJson(path.join(src, '.claude-plugin', 'plugin.json'))?.version || null
    }
    const text = (v) => (typeof v === 'string' ? v : '')
    return { name: p.name, description: text(p.description), version, category: text(p.category).toLowerCase(), author: text(p.author?.name || p.author),
      homepage: /^https?:\/\//i.test(text(p.homepage)) ? p.homepage : '' }
  })
}

// refresh: 마켓을 먼저 받아 옴 (마켓을 등록한 뒤에 추가된 플러그인은 받아 오기 전엔 보이지도, 설치되지도 않는다)
async function list({ profile, refresh } = {}) {
  profile = checkProfile(profile)
  const errors = []
  if (refresh) await cli(profile, ['marketplace', 'update'], 180000).catch((e) => errors.push(e.message))
  const markets = JSON.parse(await cli(profile, ['marketplace', 'list', '--json'], 30000) || '[]')
  return { profile, markets: merge(markets, JSON.parse(await cli(profile, ['list', '--json'], 30000) || '[]')), errors }
}
// 마켓 목록 + 설치된 것 :: 같은 플러그인이 프로젝트에도 설치돼 있으면 사용자 범위(user) 것을 본다. 마켓에서 빠진 설치본은 그 마켓 끝에 (gone)
function merge(markets, list) {
  const installed = new Map()
  for (const p of list) if (!p.id.endsWith('@builtin') && (!installed.has(p.id) || p.scope === 'user')) installed.set(p.id, p)
  const have = (p, inst) => ({ ...p, installed: inst ? inst.version || '' : null, enabled: inst ? inst.enabled !== false : null, scope: inst ? inst.scope || 'user' : null,
    update: !!(inst && p.version && inst.version && newer(p.version, inst.version)) })
  const out = markets.map((m) => ({ name: m.name, source: m.url || m.repo || m.path || '', plugins: catalog(m.installLocation || '').map((p) => {
    const id = `${p.name}@${m.name}`, inst = installed.get(id)
    installed.delete(id)
    return have({ ...p, id }, inst)
  }) }))
  for (const [id, inst] of installed) {
    const at = id.lastIndexOf('@'), market = id.slice(at + 1)
    let m = out.find((x) => x.name === market)
    if (!m) out.push(m = { name: market, source: '', gone: true, plugins: [] })
    m.plugins.push(have({ id, name: id.slice(0, at), description: '', version: null, category: '', author: '', homepage: '', gone: true }, inst))
  }
  return out
}

function checkId(id) {
  const [name, market, more] = String(id || '').split('@')
  if (more !== undefined || !NAME.test(name || '') || !NAME.test(market || '')) throw new Error(`플러그인 이름이 이상합니다: ${id}`)
  return [name, market]
}
// 설치 · 업데이트 :: 그 마켓을 먼저 받아 온다 (새 플러그인 · 새 버전이 보이게)
async function install({ profile, id }) {
  profile = checkProfile(profile); const [, market] = checkId(id)
  await cli(profile, ['marketplace', 'update', market])
  return cli(profile, ['install', id])
}
async function update({ profile, id }) {
  profile = checkProfile(profile); const [, market] = checkId(id)
  await cli(profile, ['marketplace', 'update', market])
  return cli(profile, ['update', id])
}
// 끄기 · 켜기 · 삭제 :: 이 프로필(user 범위)에 설치한 것만. 삭제해도 플러그인이 모아 둔 데이터는 남긴다
async function change({ profile, id, action }) {
  profile = checkProfile(profile); checkId(id)
  if (!['enable', 'disable', 'uninstall'].includes(action)) throw new Error(`모르는 동작입니다: ${action}`)
  return cli(profile, [action, '--scope', 'user', ...(action === 'uninstall' ? ['--keep-data'] : []), id])
}
// 마켓 추가 :: https 주소 · git@호스트:경로 · github 의 owner/repo 만
function checkSource(s) {
  s = String(s || '').trim()
  if (!/^(https:\/\/[^\s'"`]+|git@[\w.-]+:[\w./~-]+|(?!-)[\w.-]+\/[\w.-]+)$/.test(s)) throw new Error('주소는 https://…, git@호스트:경로, owner/repo 형식이어야 합니다')
  return s
}
async function addMarket({ profile, source }) {
  profile = checkProfile(profile)
  return cli(profile, ['marketplace', 'add', checkSource(source)], 180000)
}

module.exports = { list, merge, install, update, change, addMarket, newer, catalog, checkId, checkSource }
