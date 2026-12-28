# AI 연결 표준 (api 1)

CCM(Claude Code Manager)에 새 AI를 붙이려면 무엇을 갖춰야 하는지 정한 문서입니다. AI를 만드는 분이 읽는 것을 기준으로 썼습니다.

> **받는 쪽:** CCM의 설정 › 연결 › AI 연결에서 6절의 꾸러미 파일을 고르면 연결됩니다.

예시의 `my-ai`는 가상의 이름입니다. 실제 이름으로 바꿔 읽어 주세요.

## 1. 두 종류

| 종류 | 언제 | 갖출 것 |
|---|---|---|
| `claude-profile` | Claude Code를 그대로 쓰고 모델이나 게이트웨이만 다를 때 | 2절 |
| `cli` | 자체 프로그램일 때 | 3 · 4 · 5절 |

두 종류 모두 6절의 꾸러미로 CCM에 알립니다.

## 2. Claude 프로필형

- 설정 폴더는 `~/.claude-my-ai/`이고, 안의 구조는 Claude Code의 것(`CLAUDE_CONFIG_DIR`)과 같습니다.
- 폴더 안에 `settings.json`이나 `projects/`가 있어야 CCM이 찾습니다.
- 실행기 `claude-my-ai`가 PATH에 있으면 CCM은 세션을 띄울 때 그것을 씁니다. 게이트웨이를 준비하는 일은 여기서 합니다.
- **Windows에서는 실행기를 쓰지 않습니다.** `claude`를 이 설정 폴더로 바로 실행하므로, 실행기 없이도 동작해야 합니다.

## 3. 홈 폴더 (cli)

`~/.my-ai/`

| 항목 | 필요 | 내용 |
|---|---|---|
| `sessions/<id>.json` | **필수** | 대화 하나가 파일 하나 |
| `run/<id>.json` | **필수** | 실행 중인 대화 |
| `models.json` | 선택 | 그 PC에서만 더 고를 수 있는 모델 이름의 배열. 예: `["model-a", "model-b"]`. 모두에게 같은 모델은 꾸러미의 `models`에 적습니다 |
| `skills/<이름>/SKILL.md` | 선택 | 개인 스킬 |
| 그 밖의 설정 파일 | 자유 | CCM은 읽지 않습니다. 열쇠와 토큰은 여기에 두고 위 파일에는 넣지 마세요 |

### 대화 id

`YYYYMMDD-HHMMSS.mmm` 형식의 시작 시각입니다. 예: `20270104-091500.120`. 파일 이름과 파일 안의 `id`가 같아야 합니다.

### `sessions/<id>.json`

```json
{
  "id": "20270104-091500.120",
  "dir": "/Users/me/work/project",
  "model": "model-a",
  "updated": "2027-01-04T09:16:02+09:00",
  "stat": { "In": 1200, "Out": 340 },
  "messages": [
    { "role": "user", "content": "테스트를 돌려 줘", "ts": "2027-01-04T09:15:00+09:00" },
    { "role": "assistant", "content": "", "tool_calls": [
      { "function": { "name": "run", "arguments": "{\"cmd\":\"npm test\"}" } }
    ] },
    { "role": "tool", "content": "42 passed" },
    { "role": "assistant", "content": "모두 통과했습니다." }
  ]
}
```

| 항목 | 필요 | 내용 |
|---|---|---|
| `id` · `dir` · `updated` · `messages` | **필수** | `dir`은 작업 폴더의 전체 경로, `updated`는 시간대가 있는 ISO 8601 |
| `model` | 권장 | 마지막으로 쓴 모델 |
| `stat.In` · `stat.Out` | 권장 | 그 대화의 입력 · 출력 토큰 합계. 없으면 통계가 0으로 보입니다 |
| `messages[].ts` | 권장 | 메시지 시각. 없으면 `updated`를 씁니다 |

- `role`은 `system` · `user` · `assistant` · `tool`입니다. `system`은 화면에 보이지 않습니다.
- 새 메시지는 뒤에 붙입니다. 대화를 요약해 메시지 수가 줄면 CCM은 처음부터 다시 읽습니다.
- **파일은 통째로 바꿔 씁니다.** 임시 파일에 쓴 뒤 이름을 바꾸세요. 그래야 CCM이 반쯤 쓴 파일을 읽지 않습니다.

### `run/<id>.json`

```json
{ "pid": 12345, "dir": "/Users/me/work/project", "state": "busy" }
```

- `state`는 `busy`(작업 중) · `idle`(쉬는 중) · `ask`(사용자의 답을 기다림)입니다.
- 상태가 바뀔 때마다 임시 파일과 이름 바꾸기로 고쳐 쓰고, 끝날 때 지웁니다.
- 갑자기 꺼져 파일이 남아도 됩니다. CCM이 `pid`가 살아 있는지 함께 봅니다.

## 4. 프로젝트 폴더 (cli)

| 항목 | 필요 | 내용 |
|---|---|---|
| `AGENTS.md` | 권장 | 프로젝트 안내. 여러 AI가 함께 읽습니다 |
| `.agents/skills/<이름>/SKILL.md` | 권장 | 함께 쓰는 스킬 |
| `.my-ai/` | 선택 | 그 AI에만 필요한 설정 |

`.my-ai/`가 없는 폴더에서도 시작할 수 있어야 합니다. 처음 여는 프로젝트에는 아직 없기 때문입니다.

## 5. 실행 명령 (cli)

옵션 이름은 달라도 됩니다. 6절의 꾸러미에 적으면 CCM이 맞춥니다.

| 기능 | 필요 | 예 |
|---|---|---|
| 버전 출력 | **필수** | `my-ai --version` |
| 첫 지시와 함께 시작하고, 끝나면 대화형으로 계속 | **필수** | `my-ai -i -- "지시"` |
| 대화 이어가기 | **필수** | `my-ai -r <id>` |
| 모델 고르기 | 권장 | `my-ai -m <모델>` |
| 묻지 않고 실행 | 선택 | `my-ai -auto` |

- CCM은 작업 폴더에서 터미널로 실행합니다. 셸을 거치지 않으므로 지시는 줄바꿈과 따옴표까지 그대로 인자 하나로 갑니다.
- `-`로 시작하는 지시도 옵션으로 읽지 않아야 합니다. `--` 뒤에 받는 방식을 권합니다.
- 로그인은 그 프로그램이 맡습니다. CCM은 열쇠를 묻거나 보관하지 않습니다.

## 6. 꾸러미

파일 하나입니다. 이름은 `<id>.ccm.json`을 권하고, 아이콘도 이 파일 안에 넣습니다. 크기는 256KB까지입니다.

그 AI의 저장소에 두고, 사용자는 내려받아 CCM의 설정 › 연결 › AI 연결 › 「파일 고르기」로 연결합니다. 새 파일을 다시 고르면 바뀝니다.
연결하기 전에 CCM이 실행할 명령과 읽을 폴더를 보여 주고 허락을 받습니다. 프로그램은 설치하지 않습니다.

**cli**

```json
{
  "api": 1,
  "id": "my-ai",
  "kind": "cli",
  "name": "My AI",
  "desc": "사내 코딩 AI",
  "icon": "data:image/png;base64,…",
  "iconShape": "rounded",
  "color": "#4075ee",
  "bin": "my-ai",
  "home": "~/.my-ai",
  "format": "ccm-session-1",
  "models": ["model-a", "model-b"],
  "start": { "base": [], "model": ["-m", "{model}"], "prompt": ["-i", "--", "{prompt}"] },
  "permissions": { "ask": [], "auto": ["-auto"] },
  "resume": ["-r", "{id}"],
  "help": { "install": "설치 방법", "login": "로그인 방법" }
}
```

**claude-profile**

```json
{
  "api": 1,
  "id": "my-ai",
  "kind": "claude-profile",
  "name": "My AI",
  "desc": "사내 게이트웨이",
  "icon": "data:image/png;base64,…",
  "iconShape": "circle",
  "color": "#e0405f",
  "help": { "install": "설치 방법", "login": "로그인 방법" }
}
```

| 항목 | 내용 |
|---|---|
| `api` · `format` | 이 문서의 버전. 형식이 바뀌면 숫자가 올라갑니다 |
| `id` | 영문 소문자 · 숫자 · `-`. `claude-profile`이면 폴더가 `~/.claude-<id>/`입니다 |
| `desc` | 새 세션 카드에 보이는 짧은 설명. 14자 이내를 권합니다 |
| `icon` | PNG를 base64로 적은 것. 정사각형 64~512px(256px 권장), 64KB 이하. 밝은 배경과 어두운 배경에서 모두 보여야 합니다 |
| `iconShape` · `color` | `rounded`나 `circle` · 배지의 색 `#rrggbb`. 없으면 `rounded`와 회색 |
| `bin` | 실행 파일의 이름만. 경로나 셸 명령은 적을 수 없고, 셸이나 `node` · `python` 같은 실행기도 받지 않습니다 |
| `models` | 새 세션에서 고를 수 있는 모델 이름 |
| `start` · `permissions` · `resume` | 인자의 배열. 시작할 때는 `base` → 권한 → 모델 → 지시 순서로 붙습니다 |

바뀌는 값은 `{model}` · `{prompt}` · `{id}` 셋뿐이고, 배열의 한 칸을 혼자 차지해야 합니다(`"--model={model}"`은 안 됨).
쓸 수 없는 `id`: `claude` · `codex` · `agy` · `default` · `bg` · `chat` · `team` · `solo` · `model` · `why`.

**꾸러미에 넣을 수 없는 것:** 실행 코드(JS · 셸 스크립트), 열쇠, 토큰, 계정 정보.

## 7. 갖추지 못했을 때

- 꾸러미의 형식이 틀리면 연결하지 않고 무엇이 틀렸는지 알려 줍니다.
- 프로그램이나 프로필 폴더가 그 PC에 없으면 연결은 되고, 새 세션 카드는 설치한 뒤에 나타납니다. 그동안 `help.install`의 글을 보여 줍니다.
- 대화 기록은 연결할 때 검사하지 않습니다. 3절과 다르면 그 대화가 목록에 나오지 않습니다.

## 8. 확인 목록

- [ ] 처음 여는 빈 폴더에서 첫 지시와 함께 시작된다
- [ ] 시작하면 `run/<id>.json`이 생기고, 끝내면 사라진다
- [ ] 답이 끝나면 `sessions/<id>.json`에 대화와 `updated`가 남는다
- [ ] 권한을 물을 때 `state`가 `ask`가 된다
- [ ] `<이어가기 명령> <id>`로 같은 대화가 이어지고, id가 바뀌지 않는다
- [ ] `sessions/` · `run/` · `models.json`에 열쇠나 토큰이 없다
