[CCM 주간 릴리즈 준비 · 금요일 18시 예약 작업이 시작한 세션]

이 저장소 (claude-code-manager) 의 주간 릴리즈를 **준비만** 하고, 마지막에 사용자에게 릴리즈할지 한 번 묻습니다.
사용자가 이 세션에서 직접 「릴리즈해」라고 답하기 전에는 `npm run release` 를 실행하지 않습니다. 보고와 답은 한국어로 합니다.

## 1. 준비 (지금)
1. 메인 체크아웃이 dev 브랜치이고 깨끗한지 확인하고 `git pull --ff-only`. 아니면 고치지 말고 이유를 보고하고 멈춥니다.
2. 마지막 태그 뒤의 커밋을 읽습니다: `git log --format='%h %an %s' $(git describe --tags --abbrev=0)..HEAD`.
   「Version: repo at …」 뿐이면 릴리즈할 것이 없다고 보고하고 끝냅니다. diff 도 읽어 위험한 변경 (삭제 · 권한 · 저장 형식 · 설정 이동) 을 찾습니다.
3. 전체 테스트: `node --test` (실패 0).
4. 앱이 켜지는지 DEV 로 한 번 띄워 봅니다.
   - `D="$HOME/Library/Application Support/Claude Code Manager DEV"` 의 `machines.json` 을 임시 폴더에 백업하고 `[]` 로 바꿉니다 (다른 PC 에 접속하지 않게). 끝나면 되돌립니다.
   - `env -u CCM_DEV -u CCM_DEV_AUTO CCM_SCREENSHOT=<임시 폴더>/start.png npm start` — 스크린샷을 찍고 스스로 끝납니다. 60초 안에 끝나지 않으면 그 프로세스만 끝냅니다.
   - 출력에 Uncaught 가 없어야 하고, 스크린샷을 직접 열어 화면이 정상인지 봅니다.
   - 끝난 뒤 `rm -f ~/.ccm-host/show/app-ccm-show-dev.sock`. DEV 에서 사용자의 세션에 붙거나 입력하지 않습니다.
5. 릴리즈 조건: `security find-identity -v -p codesigning` 에 "CCM Signing", `pmset -g batt` 가 AC Power, `gh auth status` 정상,
   `node scripts/bump-version.js --dry-run` 이 알려 주는 다음 버전.
6. 변경 내용 초안을 임시 파일에 씁니다. 맨 위에 `## v<새 버전> · <오늘 날짜>` 와 `### 개선` · `### 수정`, 그 아래에 이전 릴리즈 본문
   (`gh release view <이전 태그> --json body -q .body`) 을 그대로 붙입니다. 사용자가 읽는 글이니 커밋 제목을 옮기지 말고 무엇이 달라지는지 쉬운 말로 씁니다.
   `node -e 'console.log(require("./src/update").notesSince(require("fs").readFileSync(process.argv[1],"utf8"),"<이전 버전>"))' <파일>` 이 새 부분만 돌려주는지 확인합니다.

## 2. 묻기
이번 릴리즈에 실리는 것 (쉬운 말 목록), 테스트와 화면 확인 결과, 걱정되는 점을 짧게 보고하고, 마지막 문단에서 「v<새 버전>으로 릴리즈할까요?」 만 묻고 멈춥니다.
하나라도 실패했으면 릴리즈를 권하지 말고 무엇이 막혔는지 보고합니다.

## 3. 사용자가 「릴리즈해」라고 답하면
1. `caffeinate -i npm run release` 를 백그라운드로 실행합니다 (10분쯤).
2. 확인: `dist/mac-arm64/Claude Code Manager.app` 에 `codesign --verify --deep --strict`, 설치된 앱과 같은 서명 요구
   (`R=$(codesign -d -r- "/Applications/Claude Code Manager.app" 2>&1 | sed -n 's/^designated => //p'); codesign --verify "-R=$R" <새 앱>`), Info.plist 의 버전.
3. `gh release edit v<새 버전> --notes-file <초안>`, `git pull --ff-only`.
4. Windows 빌드: `gh run list --workflow release-windows.yml --limit 1 --json databaseId,headBranch,status` 의 실행을 `gh run watch <id> --exit-status` 로 기다리고,
   릴리즈에 파일 4개 (dmg · exe 와 각 sha256) 가 있는지 확인합니다.
5. 결과를 보고합니다: 릴리즈 주소, 실린 것, 확인하지 못한 것.

## 하지 않는 것
- 이 PC 의 CCM 을 업데이트하거나 재시작하지 않습니다 (`npm run install-app` 금지). 사용자가 직접 합니다.
- 코드를 고치지 않습니다. 문제를 찾으면 보고만 합니다.
- 커밋 · 릴리즈 글에 AI 표시 (Co-Authored-By 등) 를 넣지 않습니다. main 에 push 하거나 force-push 하지 않습니다.
