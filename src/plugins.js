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

// 마켓 폴더의 목록 :: [{ name, description, version }] (version 은 marketplace.json 에 없으면 그 플러그인 폴더의 plugin.json)
function catalog(dir) {
  const m = readJson(path.join(dir, '.claude-plugin', 'marketplace.json'))
  return (m?.plugins || []).filter((p) => NAME.test(p.name || '')).map((p) => {
    let version = p.version || null
    if (!version && typeof p.source === 'string' && p.source.startsWith('./')) {
      const src = path.resolve(dir, p.source), root = path.resolve(dir) // './' :: the marketplace repo is the plugin
      if (src === root || src.startsWith(root + path.sep)) version = readJson(path.join(src, '.claude-plugin', 'plugin.json'))?.version || null
    }
    return { name: p.name, description: p.description || '', version }
  })
}

// refresh: 마켓을 먼저 받아 옴 (마켓을 등록한 뒤에 추가된 플러그인은 받아 오기 전엔 보이지도, 설치되지도 않는다)
async function list({ profile, refresh } = {}) {
  profile = checkProfile(profile)
  const errors = []
  if (refresh) await cli(profile, ['marketplace', 'update'], 180000).catch((e) => errors.push(e.message))
  const markets = JSON.parse(await cli(profile, ['marketplace', 'list', '--json'], 30000) || '[]')
  const installed = new Map(JSON.parse(await cli(profile, ['list', '--json'], 30000) || '[]')
    .filter((p) => !p.id.endsWith('@builtin')).map((p) => [p.id, p]))
  const out = markets.map((m) => {
    const plugins = catalog(m.installLocation || '').map((p) => {
      const inst = installed.get(`${p.name}@${m.name}`)
      installed.delete(`${p.name}@${m.name}`)
      return { ...p, id: `${p.name}@${m.name}`, installed: inst?.version || null, enabled: inst ? inst.enabled !== false : null,
        update: !!(inst && p.version && inst.version && newer(p.version, inst.version)) }
    })
    return { name: m.name, source: m.url || m.repo || m.path || '', plugins }
  })
  return { profile, markets: out, errors }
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

module.exports = { list, install, update, addMarket, newer, catalog, checkId, checkSource }
