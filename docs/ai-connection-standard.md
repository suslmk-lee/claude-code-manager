# AI 연결 표준 (초안 1)

CCM(Claude Code Manager)에 새 AI를 붙이려면 무엇을 갖춰야 하는지 정한 문서입니다. AI를 만드는 분이 읽는 것을 기준으로 썼습니다.

> **상태:** 초안입니다. CCM 안의 AI들은 이 형식의 등록표(`src/renderer/agents.js`)로 옮겼습니다.
> **외부 꾸러미를 설치하는 기능은 아직 없습니다.** 그 기능이 나올 때까지 형식이 바뀔 수 있습니다.
> `models.json`도 아직 읽지 않습니다. 지금은 내장된 AI의 모델 이름을 그 AI의 설정 파일과 지난 대화에서 찾습니다.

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
| `models.json` | 권장 | 고를 수 있는 모델 이름의 배열. 예: `["model-a", "model-b"]` |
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

```
my-ai/
  connection.json
  icon.png          256×256 투명 PNG, 64KB 이하. 밝은 배경과 어두운 배경에서 모두 보여야 합니다
```

**cli**

```json
{
  "api": 1,
  "id": "my-ai",
  "kind": "cli",
  "name": "My AI",
  "desc": "사내 코딩 AI",
  "icon": "icon.png",
  "iconShape": "rounded",
  "bin": "my-ai",
  "home": "~/.my-ai",
  "format": "ccm-session-1",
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
  "icon": "icon.png",
  "iconShape": "circle",
  "help": { "install": "설치 방법", "login": "로그인 방법" }
}
```

| 항목 | 내용 |
|---|---|
| `api` · `format` | 이 문서의 버전. 형식이 바뀌면 숫자가 올라갑니다 |
| `id` | 영문 소문자 · 숫자 · `-`. `claude-profile`이면 폴더가 `~/.claude-<id>/`입니다 |
| `desc` | 새 세션 카드에 보이는 짧은 설명. 14자 이내를 권합니다 |
| `bin` | 실행 파일의 이름만. 경로나 셸 명령은 적을 수 없습니다 |
| `start` · `permissions` · `resume` | 인자의 배열. 시작할 때는 `base` → 권한 → 모델 → 지시 순서로 붙습니다 |

바뀌는 값은 `{model}` · `{prompt}` · `{id}` 셋뿐입니다.

**꾸러미에 넣을 수 없는 것:** 실행 코드(JS · 셸 스크립트), 열쇠, 토큰, 계정 정보.

## 7. 갖추지 못했을 때

- **필수**가 빠지면 연결하지 않고 무엇이 없는지 알려 줍니다.
- **권장 · 선택**이 빠지면 연결하고, 그 기능만 「지원 안 함」으로 보여 줍니다.

## 8. 확인 목록

- [ ] 처음 여는 빈 폴더에서 첫 지시와 함께 시작된다
- [ ] 시작하면 `run/<id>.json`이 생기고, 끝내면 사라진다
- [ ] 답이 끝나면 `sessions/<id>.json`에 대화와 `updated`가 남는다
- [ ] 권한을 물을 때 `state`가 `ask`가 된다
- [ ] `<이어가기 명령> <id>`로 같은 대화가 이어지고, id가 바뀌지 않는다
- [ ] `sessions/` · `run/` · `models.json`에 열쇠나 토큰이 없다
