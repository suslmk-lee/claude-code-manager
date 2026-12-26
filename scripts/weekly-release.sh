#!/bin/zsh
# 주간 릴리즈 준비 (금 18:00, launchd com.ccm.weekly-release — README 「Weekly release」) :: a new background Claude session prepares the
# release and asks the user once; nothing is released here. Runs on the Mac that holds the signing certificate.
# WEEKLY_TEST=1: only proves the scheduled job can start a session (a one-word haiku session, no release prompt).
export PATH="$HOME/.local/bin:/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"
cd "${0:A:h}/.." || exit 1
say() { echo "$(date '+%F %T') $1"; osascript -e "display notification \"$1\" with title \"CCM 주간 릴리즈\"" 2>/dev/null; }
if [[ -n "$WEEKLY_TEST" ]]; then
  echo "$(date '+%F %T') test · cert $(security find-identity -v -p codesigning | grep -c 'CCM Signing')"
  claude --bg --name '주간 릴리즈 시험' --model haiku -- '예약 작업 시험입니다. "시작됨"이라고만 답하세요.' 2>&1 | head -1
  exit
fi
git fetch -q origin --tags || { say 'GitHub에 닿지 않아 준비하지 못했습니다'; exit 1; }
last=$(git describe --tags --abbrev=0 origin/dev) || { say '마지막 릴리즈 태그를 찾지 못했습니다'; exit 1; }
n=$(git log --oneline "$last..origin/dev" | grep -vc 'Version: repo at')
(( n )) || { say "$last 이후 새 변경이 없어 이번 주는 건너뜁니다"; exit 0; }
out=$(claude --bg --name "주간 릴리즈 $(date +%m-%d)" -- "$(cat scripts/weekly-release.md)" 2>&1) || { echo "$out"; say '준비 세션을 시작하지 못했습니다 (Claude 로그인을 확인해 주세요)'; exit 1; }
echo "$out" | head -1
say "준비를 시작했습니다 (변경 ${n}건). 끝나면 「주간 릴리즈」 세션이 릴리즈할지 묻습니다"
