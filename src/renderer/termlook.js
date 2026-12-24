'use strict';
/* global el, $, S, UPD, renderCheckResult, checkUpdateInline, keysPage, refreshAll */
// Terminal look: colour theme + font for every xterm in the app (Claude terminal and 셸). Saved in localStorage
// ("termLook"), applied live. Themes are the usual 16-colour palettes; the first one keeps xterm's defaults.

const TERM_THEMES = [
  { id: 'default', name: '기본', bg: '#111317', fg: '#ffffff', ansi: null },
  // the three tinted neutral ramps (same steps as the app themes): ramp steps for black/white, muted tinted ANSI so diffs still read
  { id: 'mauve', name: '모브 (회보라)', bg: '#17151c', fg: '#e2dde7', cursor: '#aaa2b3', sel: '#45404f', ansi: ['#292531', '#d78a8a', '#9bc4a0', '#d9c27a', '#8f9fd8', '#c4a0d4', '#8ec4c4', '#aaa2b3', '#716879', '#e6a0a0', '#b2d6b6', '#e8d59a', '#a9b7e6', '#d6b8e2', '#a8d6d6', '#e2dde7'] },
  { id: 'mocha', name: '모카 (갈색)', bg: '#211b1a', fg: '#e8d8ce', cursor: '#c1a094', sel: '#60433d', ansi: ['#382a28', '#d58a7a', '#a8b887', '#d9b36e', '#9aa6c0', '#c89ab0', '#93b8ae', '#c1a094', '#916b60', '#e4a392', '#bfcc9f', '#e6c98e', '#b3bdd2', '#d8b3c6', '#abcbc2', '#e8d8ce'] },
  { id: 'slate', name: '슬레이트 (청회색)', bg: '#111522', fg: '#dce3ef', cursor: '#98a9c4', sel: '#303d59', ansi: ['#1e263b', '#d4848e', '#93c0a3', '#d4bd7c', '#7f9ed6', '#b79bd3', '#83bfcc', '#98a9c4', '#536684', '#e39da5', '#abd3b8', '#e2d09b', '#9db7e6', '#ccb4e2', '#a0d2dc', '#dce3ef'] },
  { id: 'dracula', name: 'Dracula', bg: '#282a36', fg: '#f8f8f2', sel: '#44475a', ansi: ['#21222c', '#ff5555', '#50fa7b', '#f1fa8c', '#bd93f9', '#ff79c6', '#8be9fd', '#f8f8f2', '#6272a4', '#ff6e6e', '#69ff94', '#ffffa5', '#d6acff', '#ff92df', '#a4ffff', '#ffffff'] },
  { id: 'onedark', name: 'One Dark', bg: '#282c34', fg: '#abb2bf', cursor: '#528bff', sel: '#3e4451', ansi: ['#282c34', '#e06c75', '#98c379', '#e5c07b', '#61afef', '#c678dd', '#56b6c2', '#abb2bf', '#5c6370', '#e06c75', '#98c379', '#e5c07b', '#61afef', '#c678dd', '#56b6c2', '#ffffff'] },
  { id: 'tokyonight', name: 'Tokyo Night', bg: '#1a1b26', fg: '#c0caf5', sel: '#33467c', ansi: ['#15161e', '#f7768e', '#9ece6a', '#e0af68', '#7aa2f7', '#bb9af7', '#7dcfff', '#a9b1d6', '#414868', '#f7768e', '#9ece6a', '#e0af68', '#7aa2f7', '#bb9af7', '#7dcfff', '#c0caf5'] },
  { id: 'catppuccin', name: 'Catppuccin Mocha', bg: '#1e1e2e', fg: '#cdd6f4', cursor: '#f5e0dc', sel: '#585b70', ansi: ['#45475a', '#f38ba8', '#a6e3a1', '#f9e2af', '#89b4fa', '#f5c2e7', '#94e2d5', '#bac2de', '#585b70', '#f38ba8', '#a6e3a1', '#f9e2af', '#89b4fa', '#f5c2e7', '#94e2d5', '#a6adc8'] },
  { id: 'nord', name: 'Nord', bg: '#2e3440', fg: '#d8dee9', sel: '#434c5e', ansi: ['#3b4252', '#bf616a', '#a3be8c', '#ebcb8b', '#81a1c1', '#b48ead', '#88c0d0', '#e5e9f0', '#4c566a', '#bf616a', '#a3be8c', '#ebcb8b', '#81a1c1', '#b48ead', '#8fbcbb', '#eceff4'] },
  { id: 'gruvbox', name: 'Gruvbox Dark', bg: '#282828', fg: '#ebdbb2', sel: '#3c3836', ansi: ['#282828', '#cc241d', '#98971a', '#d79921', '#458588', '#b16286', '#689d6a', '#a89984', '#928374', '#fb4934', '#b8bb26', '#fabd2f', '#83a598', '#d3869b', '#8ec07c', '#ebdbb2'] },
  { id: 'monokai', name: 'Monokai', bg: '#272822', fg: '#f8f8f2', cursor: '#f8f8f0', sel: '#49483e', ansi: ['#272822', '#f92672', '#a6e22e', '#f4bf75', '#66d9ef', '#ae81ff', '#a1efe4', '#f8f8f2', '#75715e', '#f92672', '#a6e22e', '#f4bf75', '#66d9ef', '#ae81ff', '#a1efe4', '#f9f8f5'] },
  { id: 'solarized-dark', name: 'Solarized Dark', bg: '#002b36', fg: '#839496', cursor: '#93a1a1', sel: '#073642', ansi: ['#073642', '#dc322f', '#859900', '#b58900', '#268bd2', '#d33682', '#2aa198', '#eee8d5', '#002b36', '#cb4b16', '#586e75', '#657b83', '#839496', '#6c71c4', '#93a1a1', '#fdf6e3'] },
  { id: 'solarized-light', name: 'Solarized Light', bg: '#fdf6e3', fg: '#657b83', cursor: '#586e75', sel: '#eee8d5', ansi: ['#073642', '#dc322f', '#859900', '#b58900', '#268bd2', '#d33682', '#2aa198', '#eee8d5', '#002b36', '#cb4b16', '#586e75', '#657b83', '#839496', '#6c71c4', '#93a1a1', '#fdf6e3'] },
  { id: 'flexoki-dark', name: 'Flexoki Dark', bg: '#100f0f', fg: '#cecdc3', sel: '#282726', ansi: ['#100f0f', '#d14d41', '#879a39', '#d0a215', '#4385be', '#ce5d97', '#3aa99f', '#cecdc3', '#575653', '#af3029', '#66800b', '#ad8301', '#205ea6', '#a02f6f', '#24837b', '#fffcf0'] },
  { id: 'flexoki-light', name: 'Flexoki Light', bg: '#fffcf0', fg: '#100f0f', sel: '#e6e4d9', ansi: ['#100f0f', '#af3029', '#66800b', '#ad8301', '#205ea6', '#a02f6f', '#24837b', '#6f6e69', '#b7b5ac', '#d14d41', '#879a39', '#d0a215', '#4385be', '#ce5d97', '#3aa99f', '#cecdc3'] },
  { id: 'kanagawa-wave', name: 'Kanagawa Wave', bg: '#1f1f28', fg: '#dcd7ba', cursor: '#c8c093', sel: '#2d4f67', ansi: ['#090618', '#c34043', '#76946a', '#c0a36e', '#7e9cd8', '#957fb8', '#6a9589', '#c8c093', '#727169', '#e82424', '#98bb6c', '#e6c384', '#7fb4ca', '#938aa9', '#7aa89f', '#dcd7ba'] },
  { id: 'kanagawa-dragon', name: 'Kanagawa Dragon', bg: '#181616', fg: '#c5c9c5', cursor: '#c8c093', sel: '#2d4f67', ansi: ['#0d0c0c', '#c4746e', '#8a9a7b', '#c4b28a', '#8ba4b0', '#a292a3', '#8ea4a2', '#c8c093', '#a6a69c', '#e46876', '#87a987', '#e6c384', '#7fb4ca', '#938aa9', '#7aa89f', '#c5c9c5'] },
  { id: 'everforest-dark', name: 'Everforest Dark', bg: '#2d353b', fg: '#d3c6aa', sel: '#475258', ansi: ['#475258', '#e67e80', '#a7c080', '#dbbc7f', '#7fbbb3', '#d699b6', '#83c092', '#d3c6aa', '#475258', '#e67e80', '#a7c080', '#dbbc7f', '#7fbbb3', '#d699b6', '#83c092', '#d3c6aa'] },
  { id: 'everforest-light', name: 'Everforest Light', bg: '#fdf6e3', fg: '#5c6a72', sel: '#e0dcc7', ansi: ['#5c6a72', '#f85552', '#8da101', '#dfa000', '#3a94c5', '#df69ba', '#35a77c', '#dfddc8', '#5c6a72', '#f85552', '#8da101', '#dfa000', '#3a94c5', '#df69ba', '#35a77c', '#dfddc8'] },
  { id: 'nightowl', name: 'Night Owl', bg: '#011627', fg: '#d6deeb', cursor: '#80a4c2', sel: '#1d3b53', ansi: ['#011627', '#ef5350', '#22da6e', '#addb67', '#82aaff', '#c792ea', '#21c7a8', '#ffffff', '#575656', '#ef5350', '#22da6e', '#ffeb95', '#82aaff', '#c792ea', '#7fdbca', '#ffffff'] },
  { id: 'lightowl', name: 'Light Owl', bg: '#fbfbfb', fg: '#403f53', sel: '#e0e0e0', ansi: ['#403f53', '#de3d3b', '#08916a', '#e0af02', '#288ed7', '#d6438a', '#2aa298', '#f0f0f0', '#403f53', '#de3d3b', '#08916a', '#daaa01', '#288ed7', '#d6438a', '#2aa298', '#f0f0f0'] },
  { id: 'aura', name: 'Aura', bg: '#15141b', fg: '#edecee', cursor: '#a277ff', sel: '#29263c', ansi: ['#110f18', '#ff6767', '#61ffca', '#ffca85', '#a277ff', '#a277ff', '#61ffca', '#edecee', '#4d4d4d', '#ffca85', '#a277ff', '#ffca85', '#a277ff', '#a277ff', '#61ffca', '#edecee'] },
  { id: 'rosepine', name: 'Rosé Pine', bg: '#191724', fg: '#e0def4', cursor: '#524f67', sel: '#403d52', ansi: ['#26233a', '#eb6f92', '#31748f', '#f6c177', '#9ccfd8', '#c4a7e7', '#ebbcba', '#e0def4', '#6e6a86', '#eb6f92', '#31748f', '#f6c177', '#9ccfd8', '#c4a7e7', '#ebbcba', '#e0def4'] },
  { id: 'rosepine-moon', name: 'Rosé Pine Moon', bg: '#232136', fg: '#e0def4', cursor: '#59546d', sel: '#44415a', ansi: ['#393552', '#eb6f92', '#3e8fb0', '#f6c177', '#9ccfd8', '#c4a7e7', '#ea9a97', '#e0def4', '#6e6a86', '#eb6f92', '#3e8fb0', '#f6c177', '#9ccfd8', '#c4a7e7', '#ea9a97', '#e0def4'] },
  { id: 'rosepine-dawn', name: 'Rosé Pine Dawn', bg: '#faf4ed', fg: '#575279', cursor: '#cecacd', sel: '#dfdad9', ansi: ['#f2e9e1', '#b4637a', '#286983', '#ea9d34', '#56949f', '#907aa9', '#d7827e', '#575279', '#9893a5', '#b4637a', '#286983', '#ea9d34', '#56949f', '#907aa9', '#d7827e', '#575279'] },
  { id: 'cobalt2', name: 'Cobalt2', bg: '#193549', fg: '#ffffff', cursor: '#f0cc09', sel: '#0050a4', ansi: ['#000000', '#ff0000', '#38de21', '#ffe50a', '#1460d2', '#ff005d', '#00bbbb', '#bbbbbb', '#555555', '#f40e17', '#3bd01d', '#edc809', '#5555ff', '#ff55ff', '#6ae3fa', '#ffffff'] },
  { id: 'github-dark', name: 'Octocat Dark', bg: '#0d1117', fg: '#c9d1d9', cursor: '#58a6ff', sel: '#264f78', ansi: ['#484f58', '#ff7b72', '#3fb950', '#d29922', '#58a6ff', '#bc8cff', '#39c5cf', '#b1bac4', '#6e7681', '#ffa198', '#56d364', '#e3b341', '#79c0ff', '#d2a8ff', '#56d4dd', '#f0f6fc'] },
  { id: 'hacker-green', name: 'Hacker Green', bg: '#050a05', fg: '#5fd75f', cursor: '#5fd75f', sel: '#1b3d1b', ansi: ['#0a0f0a', '#ff5f5f', '#5fd75f', '#afd75f', '#5fafaf', '#af87d7', '#5fd7d7', '#c8e6c8', '#3d5a3d', '#ff8787', '#87ff87', '#d7ff87', '#87d7d7', '#d7afff', '#87ffff', '#e6ffe6'] },
  { id: 'hacker-blue', name: 'Hacker Blue', bg: '#050a14', fg: '#5fafff', cursor: '#5fafff', sel: '#17304d', ansi: ['#0a0f1a', '#ff5f5f', '#5fd75f', '#d7d75f', '#5fafff', '#af87ff', '#5fd7ff', '#c8d8f0', '#3d4f6e', '#ff8787', '#87ff87', '#ffff87', '#87c7ff', '#d7afff', '#87ffff', '#e6f0ff'] },
];
const ANSI_KEYS = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white', 'brightBlack', 'brightRed', 'brightGreen', 'brightYellow', 'brightBlue', 'brightMagenta', 'brightCyan', 'brightWhite'];
const DEFAULT_FONT_STACK = '"D2Coding", "NanumGothicCoding", Menlo, Consolas, "Cascadia Mono", ui-monospace, monospace';
// monospace families worth offering when installed (checked below); anything else goes in the free-text field
const FONT_CANDIDATES = ['D2Coding', 'D2CodingLigature', 'NanumGothicCoding', 'JetBrains Mono', 'JetBrainsMono Nerd Font', 'Fira Code', 'FiraCode Nerd Font', 'Cascadia Code', 'Cascadia Mono', 'SF Mono', 'Menlo', 'Monaco', 'Source Code Pro', 'IBM Plex Mono', 'Hack', 'Hack Nerd Font', 'MesloLGS NF', 'Inconsolata', 'Ubuntu Mono', 'Roboto Mono', 'Victor Mono', 'Iosevka', 'Consolas', 'Courier New', 'Pretendard Mono', 'Sarasa Mono K'];

const LOOK = (() => { try { return { app: 'default', theme: 'default', surface: 'glass', font: '', size: 13, alpha: 1, termClicks: 'off', ...JSON.parse(localStorage.getItem('termLook') || '{}') }; } catch { return { app: 'default', theme: 'default', surface: 'glass', font: '', size: 13, alpha: 1, termClicks: 'off' }; } })();
api.remoteSet(LOOK.remote === 'on').catch(() => {}); // 폰 원격 (src/remote.js) :: 켜 둔 채 재시작하면 바로 다시 붙는다
api.ccmsendAutoStop(LOOK.sendAutoStop !== 'off').catch(() => {}); // ccm-send 가 만든 세션이 다른 모델로 넘어가면 멈춤 (기본 켬)
api.ccmsendPickModels(LOOK.sendPickModels !== 'off').catch(() => {}); // 하위 세션의 모델을 맡긴 세션이 고름 (기본 켬)
api.ccmsendArchiveHours(LOOK.sendArchiveHours ?? 24).catch(() => {}); // 회신 뒤 이만큼 지시가 없으면 보관 (0 = 끔)
// card style (surface): how cards, tiles, tabs and stat blocks are drawn — style.css keys every rule off html[data-surface]
const SURFACES = [
  { id: 'glass', name: '리퀴드 글라스', hint: '반투명 유리 · 굴절 림 · 광택 · 색 번짐' },
  { id: 'mono', name: '모노라인 미니멀', hint: '1px 선 · 작은 반경 · 그림자 없음 · 간격과 글자로 위계' },
  { id: 'tonal', name: '플랫 톤 계층', hint: '테두리 없이 밝기 단계로 층 구분 · 알약 버튼 (Material 3)' },
  { id: 'neo', name: '네오모피즘', hint: '배경과 같은 색 · 밝은/어두운 그림자 두 개로 돌출, 눌린 상태는 함몰' },
  { id: 'paper', name: '레이어드 페이퍼', hint: '종이가 겹쳐 쌓인 느낌 · 아래로 겹치는 장 · 부드러운 깊이' },
  { id: 'glow', name: '아웃라인 글로우', hint: '얇은 테두리와 강조색 발광 · 활성 요소만 빛남 · 터미널 톤' },
  { id: 'aurora', name: '오로라', hint: '흐릿한 색 덩어리 배경 위 반투명 카드 · 림과 광택 없음' },
  { id: 'brutal', name: '브루탈리즘', hint: '굵은 단색 테두리 · 직각에 가까운 모서리 · 오프셋 그림자' },
];

// App (chrome) themes: base colours only — style.css derives buttons, hovers, selections, borders from them with color-mix.
const APP_THEMES = [
  { id: 'default', name: '기본 (그라파이트 · 주황)', bg: '#111317', panel: '#181b21', line: '#2a2f3a', fg: '#d7dae0', dim: '#8a919e', acc: '#d97757', ok: '#4caf7d', warn: '#e0b341', bad: '#e05d5d', field: '#0d0f13', link: '#8ab4f8' },
  { id: 'graphite-blue', name: '그라파이트 · 파랑', bg: '#111317', panel: '#181b21', line: '#2a2f3a', fg: '#d7dae0', dim: '#8a919e', acc: '#5b9cf6', ok: '#4caf7d', warn: '#e0b341', bad: '#e05d5d', field: '#0d0f13', link: '#8ab4f8' },
  { id: 'graphite-green', name: '그라파이트 · 초록', bg: '#101412', panel: '#161c18', line: '#27312b', fg: '#d6dfd8', dim: '#88968c', acc: '#4caf7d', ok: '#6fcf97', warn: '#e0b341', bad: '#e05d5d', field: '#0b0f0d', link: '#8fd3b0' },
  { id: 'mono', name: '모노크롬', bg: '#0e0e10', panel: '#161618', line: '#2a2a2e', fg: '#e4e4e7', dim: '#8e8e95', acc: '#c9c9cf', ok: '#9ad0a8', warn: '#d9c27a', bad: '#d97b7b', field: '#0a0a0b', link: '#b8c4ff', onAcc: '#111' },
  // tinted 6-step neutral ramps (bg → panel → line → · → dim → fg); the accent is the lightest step, status colours stay muted
  { id: 'mauve', name: '모브 (회보라)', bg: '#17151c', panel: '#292531', line: '#45404f', fg: '#e2dde7', dim: '#aaa2b3', acc: '#e2dde7', ok: '#9ad0a8', warn: '#d9c27a', bad: '#d97b7b', field: '#17151c', link: '#c4b5e0', onAcc: '#17151c' },
  { id: 'mocha', name: '모카 (갈색)', bg: '#211b1a', panel: '#382a28', line: '#60433d', fg: '#e8d8ce', dim: '#c1a094', acc: '#e8d8ce', ok: '#9ad0a8', warn: '#d9c27a', bad: '#d97b7b', field: '#211b1a', link: '#d9b48f', onAcc: '#211b1a' },
  { id: 'slate', name: '슬레이트 (청회색)', bg: '#111522', panel: '#1e263b', line: '#303d59', fg: '#dce3ef', dim: '#98a9c4', acc: '#dce3ef', ok: '#9ad0a8', warn: '#d9c27a', bad: '#d97b7b', field: '#111522', link: '#9fb4e0', onAcc: '#111522' },
  { id: 'dracula', name: 'Dracula', bg: '#282a36', panel: '#21222c', line: '#44475a', fg: '#f8f8f2', dim: '#8d93b3', acc: '#bd93f9', ok: '#50fa7b', warn: '#f1fa8c', bad: '#ff5555', field: '#1e1f29', link: '#8be9fd', onAcc: '#1b1c26' },
  { id: 'nord', name: 'Nord', bg: '#2e3440', panel: '#272c36', line: '#434c5e', fg: '#eceff4', dim: '#9aa5b5', acc: '#88c0d0', ok: '#a3be8c', warn: '#ebcb8b', bad: '#bf616a', field: '#242933', link: '#81a1c1', onAcc: '#1f252e' },
  { id: 'tokyonight', name: 'Tokyo Night', bg: '#1a1b26', panel: '#16161e', line: '#2f3549', fg: '#c0caf5', dim: '#7982a9', acc: '#7aa2f7', ok: '#9ece6a', warn: '#e0af68', bad: '#f7768e', field: '#13131a', link: '#7dcfff', onAcc: '#14151f' },
  { id: 'catppuccin', name: 'Catppuccin Mocha', bg: '#1e1e2e', panel: '#181825', line: '#313244', fg: '#cdd6f4', dim: '#a6adc8', acc: '#cba6f7', ok: '#a6e3a1', warn: '#f9e2af', bad: '#f38ba8', field: '#11111b', link: '#89b4fa', onAcc: '#1e1e2e' },
  { id: 'gruvbox', name: 'Gruvbox', bg: '#282828', panel: '#1d2021', line: '#3c3836', fg: '#ebdbb2', dim: '#a89984', acc: '#fe8019', ok: '#b8bb26', warn: '#fabd2f', bad: '#fb4934', field: '#1b1b1b', link: '#83a598', onAcc: '#1d2021' },
  { id: 'rosepine', name: 'Rosé Pine', bg: '#191724', panel: '#1f1d2e', line: '#403d52', fg: '#e0def4', dim: '#908caa', acc: '#ebbcba', ok: '#9ccfd8', warn: '#f6c177', bad: '#eb6f92', field: '#15131f', link: '#c4a7e7', onAcc: '#191724' },
  { id: 'solarized-dark', name: 'Solarized Dark', bg: '#002b36', panel: '#073642', line: '#12515f', fg: '#eee8d5', dim: '#93a1a1', acc: '#268bd2', ok: '#859900', warn: '#b58900', bad: '#dc322f', field: '#00242e', link: '#2aa198' },
  // 스모크드 글래스 (QuantumMate 와 같은 3종): blurred colour clouds behind dark see-through panels; `page` is the cloud layer
  { id: 'smoked-dusk', name: '스모크드 글래스 · 노을', bg: '#1d1c1b', acc: '#7ee0a8', field: '#171615', link: '#a6ecc3', panel: '#23262b', line: '#383b40', fg: '#eceae6', dim: '#a3a19c', ok: '#7fcf9c', warn: '#e0b860', bad: '#e07a72', onAcc: '#13161a', smoked: true,
    page: 'radial-gradient(60% 55% at 70% 55%, #6e4334 0%, transparent 60%), radial-gradient(45% 40% at 25% 30%, #384f5e 0%, transparent 65%), radial-gradient(50% 50% at 55% 90%, #2d2620 0%, transparent 70%), radial-gradient(40% 35% at 90% 15%, #4d5866 0%, transparent 70%), linear-gradient(180deg, #282d34 0%, #1c1a19 100%)' },
  { id: 'smoked-aurora', name: '스모크드 글래스 · 오로라', bg: '#0f1014', acc: '#c8f24a', field: '#0b0c0f', link: '#d9f77d', panel: '#23262b', line: '#383b40', fg: '#eceae6', dim: '#a3a19c', ok: '#7fcf9c', warn: '#e0b860', bad: '#e07a72', onAcc: '#13161a', smoked: true,
    page: 'radial-gradient(55% 50% at 20% 25%, #1c5f52 0%, transparent 62%), radial-gradient(50% 45% at 80% 30%, #35398a 0%, transparent 62%), radial-gradient(60% 55% at 60% 95%, #5e2a53 0%, transparent 65%), linear-gradient(180deg, #14161c 0%, #0e0f13 100%)' },
  { id: 'smoked-quantum', name: '스모크드 글래스 · 천지인', bg: '#121418', acc: '#6b97e0', field: '#0d0f12', link: '#9cbcf0', panel: '#23262b', line: '#383b40', fg: '#eceae6', dim: '#a3a19c', ok: '#7fcf9c', warn: '#e0b860', bad: '#e07a72', onAcc: '#13161a', smoked: true,
    page: 'radial-gradient(50% 45% at 15% 20%, rgba(91, 138, 214, .45) 0%, transparent 62%), radial-gradient(45% 45% at 85% 25%, rgba(121, 186, 55, .32) 0%, transparent 62%), radial-gradient(55% 50% at 55% 100%, rgba(242, 73, 65, .34) 0%, transparent 65%), linear-gradient(180deg, #171a20 0%, #101216 100%)' },
  { id: 'light', name: '라이트 (주황)', light: true, bg: '#f6f7f9', panel: '#ffffff', line: '#d9dde3', fg: '#1f2329', dim: '#6b7380', acc: '#d97757', ok: '#2e9b5f', warn: '#b98900', bad: '#d64545', field: '#ffffff', link: '#1a56db', strong: '#000' },
  { id: 'solarized-light', name: 'Solarized Light', light: true, bg: '#fdf6e3', panel: '#eee8d5', line: '#d9d2bd', fg: '#073642', dim: '#657b83', acc: '#cb4b16', ok: '#859900', warn: '#b58900', bad: '#dc322f', field: '#fffdf5', link: '#268bd2', strong: '#002b36' },
  { id: 'latte', name: 'Catppuccin Latte', light: true, bg: '#eff1f5', panel: '#e6e9ef', line: '#ccd0da', fg: '#4c4f69', dim: '#6c6f85', acc: '#8839ef', ok: '#40a02b', warn: '#df8e1d', bad: '#d20f39', field: '#ffffff', link: '#1e66f5', strong: '#1e1e2e' },
];
const appTheme = () => APP_THEMES.find((t) => t.id === LOOK.app) || APP_THEMES[0];
function applyAppTheme() {
  const a = appTheme(), st = document.documentElement.style;
  for (const k of ['bg', 'panel', 'line', 'fg', 'dim', 'acc', 'ok', 'warn', 'bad', 'field', 'link']) st.setProperty(`--${k}`, a[k]);
  st.setProperty('--on-acc', a.onAcc || '#fff');
  st.setProperty('--strong', a.strong || '#fff');
  st.setProperty('--page-bg', a.page || 'none'); document.documentElement.classList.toggle('smoked', !!a.smoked);
  st.colorScheme = a.light ? 'light' : 'dark'; // scrollbars, form controls
}
// the 기본 terminal theme follows the app theme's background (so a light app theme gets a light terminal)
const termBase = (t) => (t.id === 'default' ? { bg: appTheme().bg, fg: appTheme().light ? appTheme().fg : '#ffffff' } : { bg: t.bg, fg: t.fg });
// terminal background transparency (macOS: the window is created transparent, so the desktop shows through the terminal only)
const alphaOn = () => isMac && LOOK.alpha < 1;
const withAlpha = (hex, a) => { const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex); return m ? `rgba(${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)}, ${a})` : hex; };
const saveLook = () => { try { localStorage.setItem('termLook', JSON.stringify(LOOK)); } catch { /* fine */ } };

function xtermTheme(t) {
  const base = termBase(t);
  const th = { background: base.bg, foreground: base.fg, cursor: t.cursor || base.fg, cursorAccent: base.bg, selectionBackground: t.sel || undefined };
  if (t.ansi) ANSI_KEYS.forEach((k, i) => { th[k] = t.ansi[i]; });
  const out = t.id === 'default' && !appTheme().light ? { background: base.bg } : th; // dark default: xterm's own colours for the rest
  if (alphaOn() || appTheme().smoked) out.background = 'rgba(0, 0, 0, 0)'; // the pane paints the one translucent layer (--term-bg); xterm must not add a second one
  return out;
}
const currentTheme = () => TERM_THEMES.find((t) => t.id === LOOK.theme) || TERM_THEMES[0];
const fontFamily = () => (LOOK.font ? `${/^[a-z-]+$/.test(LOOK.font) ? LOOK.font : `"${LOOK.font.replace(/"/g, '')}"`}, ${DEFAULT_FONT_STACK}` : DEFAULT_FONT_STACK); // generic keywords (ui-monospace) stay unquoted
// what newXterm() passes to the Terminal constructor
function xtermOptions() { return { theme: xtermTheme(currentTheme()), fontFamily: fontFamily(), fontSize: Number(LOOK.size) || 13, allowTransparency: true }; }

// canvas width trick: a family is installed when text measures differently from the generic fallback alone
const hasFont = (() => {
  let ctx; const cache = new Map();
  return (name) => {
    if (cache.has(name)) return cache.get(name);
    ctx ||= document.createElement('canvas').getContext('2d');
    const w = (f) => { ctx.font = `48px ${f}`; return ctx.measureText('mmmmmmmmmmlli1O0WWW한글').width; };
    const ok = ['monospace', 'serif'].some((g) => w(`"${name}", ${g}`) !== w(g));
    cache.set(name, ok); return ok;
  };
})();

function applyLook() {
  const o = xtermOptions();
  applyAppTheme();
  document.documentElement.dataset.surface = SURFACES.some((x) => x.id === LOOK.surface) ? LOOK.surface : 'glass';
  for (const seg of document.querySelectorAll('.seg.has-ind')) { seg.classList.remove('has-ind'); seg.querySelector('.seg-ind')?.remove(); } // the sliding marker copied the old style: the button shows its own until the next render
  const tbg = termBase(currentTheme()).bg;
  document.documentElement.style.setProperty('--term-bg', appTheme().smoked ? withAlpha(tbg, 0.42) : alphaOn() ? withAlpha(tbg, LOOK.alpha) : tbg); // smoked: the colour clouds show through the terminal
  document.documentElement.classList.toggle('translucent', alphaOn()); // page chrome stays opaque, the terminal areas go see-through
  for (const t of [...(S.terms?.values() || []), ...(S.shells?.values() || [])]) {
    t.term.options.theme = o.theme; t.term.options.fontFamily = o.fontFamily; t.term.options.fontSize = o.fontSize;
    if (t.box.isConnected) t.fit.fit();
    t.syncSelection?.(); // the click-forwarding toggle decides who owns a drag
  }
  saveLook();
  $('#term-look')?.querySelectorAll('.theme-row[data-id]').forEach((r) => r.classList.toggle('sel', r.dataset.id === LOOK.theme));
  $('#term-look')?.querySelectorAll('.theme-row[data-app]').forEach((r) => r.classList.toggle('sel', r.dataset.app === LOOK.app));
  $('#term-look')?.querySelectorAll('.theme-row[data-surface]').forEach((r) => r.classList.toggle('sel', r.dataset.surface === LOOK.surface));
}
applyLook(); // the pane background follows the theme from the first paint

function swatch(t) { // mini preview like a theme gallery: two text bars, then green / fg / yellow blocks
  const c = (i, fb) => (t.ansi ? t.ansi[i] : fb), base = termBase(t);
  return el('span', { class: 'swatch', style: `background:${base.bg};border-color:${t.ansi ? c(8, '#444') : appTheme().line}` },
    el('i', { style: `background:${base.fg};width:70%` }), el('i', { style: `background:${c(8, appTheme().dim)};width:55%` }),
    el('b', {}, el('i', { style: `background:${c(2, appTheme().ok)};width:28%` }), el('i', { style: `background:${base.fg};width:34%` }), el('i', { style: `background:${c(3, appTheme().warn)};width:8%` })));
}
function uiSwatch(a) { // mini app window: header strip with the accent dot, body with text lines and an accent pill
  return el('span', { class: 'ui-swatch', style: `background:${a.bg};border-color:${a.line}` },
    el('span', { class: 'top', style: `background:${a.panel};border-bottom:1px solid ${a.line}` }, el('i', { style: `background:${a.acc}` }), el('i', { style: `background:${a.dim}` }), el('i', { style: `background:${a.dim}` })),
    el('span', { class: 'body' }, el('i', { style: `background:${a.fg};width:72%` }), el('i', { style: `background:${a.dim};width:50%` }), el('i', { style: `background:${a.acc};width:30%;height:5px` })));
}
let lookPage = 'app'; // the section last viewed; reopening lands there
let LAB_ON = new Set(); // 켜 둔 실험 기능 (src/lab.js): 원격 PC 쪽 화면은 켜져 있을 때만
api.labList().then((l) => { LAB_ON = new Set(l.map((x) => x.id)); }).catch(() => {});
// 설정 › 원격 PC (실험 기능 'remote', src/machines.js) :: A. 이 PC 를 원격 PC 로 쓸 준비  B. 다른 PC 등록
const MACHINE_ST = { online: '연결됨', connecting: '연결 중', offline: '끊김', auth: '키 인증 실패', node: 'Node 없음', error: '오류', off: '꺼짐' };
// 설정 › 브라우저 계정 (src/vault.js, 실험 기능 'browser') :: 사이트별 · 권한별 계정. 비밀번호는 가리고, 「보기」는 Touch ID 뒤에 10초만
function accountsPage() {
  const list = el('div', { class: 'ccmy-notes' }), logBox = el('div', { class: 'ccmy-notes' }), msg = el('span', { class: 'hint' });
  const errText = (e) => String(e?.message || e).replace(/^.*?Error: /, '');
  const POL = { auto: '자동 입력', ask: '매번 묻기' };
  const LAST = { ok: ['ok', '로그인 칸 넘어감'], rejected: ['bad', '거절된 듯 (로그인 칸 그대로)'], failed: ['bad', '넣지 못함'], declined: ['wait', '사용자가 거절'] };
  const when = (t) => new Date(t).toLocaleString(), who = (l) => (l.session === '사용자' ? '사용자' : `세션 ${String(l.session).slice(0, 8)}`);
  const warn = el('p', { class: 'hint acct-warn' });
  let log = [];
  // 고치기 :: everything but the site. The name and role are what sessions see; the note only the user
  const editor = (a, box) => {
    const i = (v, ph, max) => el('input', { value: v || '', placeholder: ph, maxlength: max, autocomplete: 'off', spellcheck: 'false' });
    const e = { label: i(a.label, '예: 조직 관리자', '40'), role: i(a.role, '예: 조직 보안 관리자 — login 으로 고를 수 있음', '40'), note: i(a.note, '만료일 · 용도 (세션에는 안 보임)', '200'),
      sites: i(a.sites.map((o) => o.replace(/^https:\/\//, '')).join(' '), '로그인이 이 사이트로 넘어오는 서비스 주소 (띄어 써서 여럿)'), pw: el('input', { type: 'password', placeholder: '바꿀 때만', autocomplete: 'new-password' }),
      showId: el('input', { type: 'checkbox', checked: a.showId ? '' : null }) };
    const err = el('span', { class: 'err' }), row = (nm, input) => el('label', { class: 'br-field' }, el('span', { class: 'nm', text: nm }), input);
    const save = async () => { try { await api.vaultSave({ id: a.id, label: e.label.value, role: e.role.value, note: e.note.value, sites: e.sites.value, showId: e.showId.checked, pw: e.pw.value || undefined }); fill(); } catch (x) { err.textContent = errText(x); } };
    const mine = log.filter((l) => (l.id ? l.id === a.id : l.origin === a.origin && l.label === a.label)).slice(0, 8);
    box.querySelector('.acct-edit')?.remove();
    box.append(el('div', { class: 'acct-edit' },
      el('div', { class: 'grid' }, row('이름 — 세션(AI)에게 보임', e.label), row('역할 — 세션에게 보임', e.role), row('메모', e.note), row('새 비밀번호', e.pw)),
      row('SSO :: 이 계정으로 로그인하는 다른 사이트', e.sites),
      el('label', { class: 'look-check' }, e.showId, ' 이 계정의 ID 를 세션에게 보여 줌 — 점검 도구가 어느 ID 가 어느 역할인지 적어야 할 때'),
      el('div', { class: 'acts' }, err, el('button', { text: '닫기', onclick: () => box.querySelector('.acct-edit').remove() }), el('button', { class: 'primary', text: '저장', onclick: save })),
      el('div', { class: 'acct-log' }, el('span', { class: 'nm', text: '이 계정의 최근 기록' }), ...(mine.length ? mine.map((l) => el('div', { text: `${when(l.t)} · ${who(l)} · ${l.result}` })) : [el('div', { text: '없음' })]))));
    e.label.focus();
  };
  const card = (a) => {
    const pw = el('span', { class: 'hint acct-pw', text: '••••••' }), st = a.last && LAST[a.last.result];
    const box = el('div', { class: 'acct' + (a.policy === 'ask' ? ' ask' : '') + (a.suspect ? ' suspect' : '') });
    box.append(el('div', { class: 'acct-row' },
      el('i', { class: 'dot ' + (st ? st[0] : 'none'), 'data-tip': st ? `마지막 로그인 :: ${st[1]} · ${when(a.last.t)}` : '세션이 아직 로그인하지 않음' }),
      el('span', { class: 'who' }, el('b', { text: a.label }), a.role ? el('span', { class: 'chip', text: a.role }) : null,
        a.suspect ? el('span', { class: 'chip bad', text: '이름에 비밀번호', 'data-tip': '이름이나 역할에 이 계정의 비밀번호가 들어 있습니다. 세션에는 이 계정을 보여 주지 않습니다 — 고치기에서 바꿔 주세요' }) : null,
        el('span', { class: 'id', text: a.user + (a.showId ? ' · 세션에 보임' : ''), 'data-tip': a.note || null }), a.note ? el('span', { class: 'id', text: `· ${a.note}` }) : null),
      el('span', { class: 'id', text: a.lastUsed ? when(a.lastUsed) : '안 씀', 'data-tip': '마지막으로 넣은 때' }), pw,
      el('select', { onchange: async (e) => { try { await api.vaultSave({ id: a.id, policy: e.target.value }); fill(); } catch (err) { msg.textContent = errText(err); } } },
        ...Object.entries(POL).map(([k, v]) => el('option', { value: k, text: v, selected: k === a.policy ? '' : null }))),
      el('button', { text: '보기', onclick: async () => { try { pw.textContent = await api.vaultReveal(a.id); setTimeout(() => { pw.textContent = '••••••'; }, 10000); } catch (err) { msg.textContent = errText(err); } } }),
      el('button', { text: '고치기', onclick: () => editor(a, box) }),
      el('button', { text: '복제', 'data-tip': '같은 사이트 · 역할로 아래 추가 칸을 채움 (ID · 비밀번호는 새로)', onclick: () => { f.url.value = a.origin; f.role.value = a.role; f.label.value = ''; f.policy.value = a.policy; f.label.focus(); } }),
      el('button', { class: 'x', text: '×', 'aria-label': '삭제', onclick: async () => { if (confirm(`${a.origin} · ${a.label} 계정을 지울까요?`)) { await api.vaultRemove(a.id); fill(); } } })));
    return box;
  };
  const fill = async () => {
    const all = await api.vaultList();
    log = await api.vaultLog();
    const by = new Map();
    for (const a of all.sort((x, y) => x.origin.localeCompare(y.origin) || x.label.localeCompare(y.label))) by.set(a.origin, [...(by.get(a.origin) || []), a]);
    const bad = all.filter((a) => a.suspect).length;
    warn.textContent = bad ? `이름이나 역할에 비밀번호가 들어간 계정이 ${bad}개 있습니다 (빨간 표시). 세션에는 보이지 않게 막았으니 고치기에서 이름을 바꿔 주세요.` : '';
    list.replaceChildren(...(all.length ? [...by].map(([o, as]) => {
      const sso = [...new Set(as.flatMap((a) => a.sites))].map((x) => x.replace(/^https:\/\//, ''));
      return el('div', { class: 'acct-site' }, el('div', { class: 'acct-site-hd' }, el('b', { text: o.replace(/^https:\/\//, '') }), el('span', { text: `${as.length}개${sso.length ? ` · SSO: ${sso.join(' · ')}` : ''}` })), ...as.map(card));
    }) : [el('p', { class: 'hint', text: '저장한 계정이 없습니다. 아래에서 추가하거나, 브라우저 칸에서 직접 로그인하면 저장할지 묻습니다.' })]));
    logBox.replaceChildren(...(log.length ? log.slice(0, 15).map((l) => el('div', { class: 'ccmy-note' }, el('span', { class: 'ccmy-tag wait', text: l.result.split(':')[0] }),
      el('span', { text: `${when(l.t)} · ${l.origin.replace(/^https:\/\//, '')} · ${l.label} · ${who(l)}`, 'data-tip': l.result })))
      : [el('p', { class: 'hint', text: '기록이 없습니다.' })]));
  };
  const f = { url: el('input', { placeholder: '로그인 페이지 주소 (https://…)', autocomplete: 'off' }), label: el('input', { placeholder: '이름 — 세션에 보임 (비밀번호 말고)', maxlength: '40', autocomplete: 'off' }),
    role: el('input', { placeholder: '역할 (선택, 예: 조직 관리자)', maxlength: '40', autocomplete: 'off' }),
    user: el('input', { placeholder: 'ID', autocomplete: 'off', spellcheck: 'false' }), pw: el('input', { type: 'password', placeholder: '비밀번호', autocomplete: 'new-password' }),
    policy: el('select', { style: 'width:auto' }, el('option', { value: '', text: '기본 (관리자는 매번 묻기)' }), ...Object.entries(POL).map(([k, v]) => el('option', { value: k, text: v }))) };
  const add = async () => { try { await api.vaultSave({ url: f.url.value.trim(), label: f.label.value, role: f.role.value, user: f.user.value, pw: f.pw.value, policy: f.policy.value || undefined }); f.label.value = f.role.value = f.user.value = f.pw.value = ''; msg.textContent = ''; fill(); } catch (e) { msg.textContent = errText(e); } };
  fill();
  const openSel = el('select', { style: 'width:auto', onchange: (e) => { LOOK.browserOpen = e.target.value; applyLook(); } },
    el('option', { value: '', text: '필요할 때만 열기 (기본)', selected: LOOK.browserOpen === 'always' ? null : '' }), el('option', { value: 'always', text: '항상 열기', selected: LOOK.browserOpen === 'always' ? '' : null }));
  return el('div', {},
    el('label', { class: 'look-field' }, 'Claude 가 조작할 때', openSel),
    el('p', { class: 'hint', text: '필요할 때만 :: 화면을 가리지 않고 뒤에서 조작하고, 주소 줄의 「브라우저」 버튼에 하는 일을 보여 줍니다. 시안 보여 주기 · 로그인 도움 · Claude 가 보여 달라고 할 때만 칸이 열립니다. 항상 :: 조작할 때마다 칸을 엽니다.' }),
    el('div', { class: 'look-label', text: '계정' }),
    el('p', { class: 'hint', text: '세션의 Claude 가 브라우저 칸에서 로그인할 때 쓰는 계정입니다 (ccm-browser login). Claude 에게는 이름 · 역할 · 마지막 결과만 보이고 (ID 는 허락한 계정만) ID/비밀번호는 CCM 이 직접 넣습니다. 이름 칸에 비밀번호를 넣지 마세요. 저장한 주소와 정확히 같은 사이트(https)에서만 넣습니다.' }),
    warn, list,
    el('div', { class: 'look-label', text: '계정 추가' }),
    el('div', { class: 'ccmy-note-add' }, f.url), el('div', { class: 'ccmy-note-add' }, f.label, f.role), el('div', { class: 'ccmy-note-add' }, f.user, f.pw, f.policy, el('button', { text: '추가', onclick: add })), msg,
    el('p', { class: 'hint', text: '비밀번호는 이 PC 의 키체인 키로 암호화해 이 PC 에만 둡니다. 「매번 묻기」 계정은 넣기 전에 창으로 묻고, 세션은 그 창에 답할 수 없습니다. 2단계 인증 · 캡차는 저장하지 않고 직접 하도록 넘깁니다.' }),
    el('div', { class: 'look-label', text: '최근 기록 (비밀번호는 기록하지 않음)' }), logBox);
}
// 설정 › 플러그인 (src/plugins.js) :: 설치됨 (업데이트가 위) · 둘러보기 (찾기 + 분류) · 마켓플레이스. 줄을 누르면 그 자리에서 자세히, ••• 은 끄기 · 삭제
let pluginProfile = 'default', pluginTab = 'installed';
const PLUGIN_CATS = { development: '개발', productivity: '생산성', database: '데이터베이스', monitoring: '모니터링', security: '보안', design: '디자인', deployment: '배포', testing: '테스트' };
function pluginsPage() {
  const errText = (e) => String(e?.message || e).replace(/^.*?Error: /, '');
  const tabs = el('div', { class: 'plug-tabs', role: 'tablist' }), body = el('div', {}), list = el('div', {}), chips = el('div', { class: 'plug-chips' });
  const state = el('span', { class: 'hint' }), msg = el('p', { class: 'plug-msg', role: 'status', hidden: '' }), open = new Set(); // open: ids of the rows showing their details
  let busy = null, last = null, cat = '', limit = 100, asked = 0; // busy: { id, text } while a claude plugin command runs
  const all = () => (last?.markets || []).flatMap((m) => m.plugins.map((p) => ({ ...p, market: m.name })));
  const catOf = (p) => PLUGIN_CATS[p.category] || '기타';
  const say = (t, bad) => { msg.textContent = t; msg.hidden = !t; msg.classList.toggle('bad', !!bad); };
  const menu = (p) => { // a popover: 설정 is a modal dialog, where the app's right-click menu (#ctx) cannot be clicked
    const pop = el('div', { class: 'plug-menu', popover: 'auto', 'data-own-esc': '' },
      el('button', { text: p.enabled ? '끄기' : '켜기', onclick: () => { pop.hidePopover(); run(p, p.enabled ? 'disable' : 'enable'); } }),
      el('button', { class: 'danger', text: '삭제', onclick: async () => { pop.hidePopover();
        if (await askConfirm(`"${p.name}" 플러그인을 삭제할까요?\n새로 시작하는 세션부터 쓸 수 없습니다. 다시 설치할 수 있습니다.`, { title: '플러그인 삭제', ok: '삭제' })) run(p, 'uninstall'); } }));
    const b = el('button', { class: 'plug-more', text: '•••', 'aria-label': `${p.name} 메뉴`, 'data-own-esc': '', disabled: busy ? '' : null, onclick: () => {
      pop.showPopover(); const r = b.getBoundingClientRect(), h = pop.offsetHeight;
      pop.style.left = `${r.right - pop.offsetWidth}px`; pop.style.top = `${r.bottom + 4 + h > innerHeight ? r.top - h - 4 : r.bottom + 4}px`; pop.firstChild.focus();
    } });
    return el('span', {}, b, pop);
  };
  const row = (p, browse) => {
    const on = open.has(p.id), mine = p.scope === 'user', has = p.installed !== null;
    const note = [browse ? p.market : p.update ? `${p.installed} → ${p.version}` : p.installed, p.enabled === false && '꺼짐', has && !mine && '프로젝트에 설치됨', p.gone && '마켓플레이스에 없음'].filter(Boolean).join(' · ');
    const act = busy?.id === p.id ? el('span', { class: 'hint', text: busy.text }) : !has ? el('button', { text: '설치', disabled: busy ? '' : null, onclick: () => run(p, 'install') })
      : p.update && mine ? el('button', { class: 'primary', text: '업데이트', disabled: busy ? '' : null, onclick: () => run(p, 'update') }) : browse ? el('span', { class: 'hint', text: '설치됨' }) : null;
    const facts = [['분류', PLUGIN_CATS[p.category] || p.category], ['만든 곳', p.author], ['마켓플레이스', p.market], ['설치한 버전', p.installed], ['최신 버전', p.version]].filter((x) => x[1]);
    return el('div', { class: 'plug-row' + (on ? ' open' : '') + (p.enabled === false ? ' off' : '') },
      el('div', { class: 'plug-line' },
        el('button', { class: 'plug-main', 'aria-expanded': String(on), onclick: () => { if (!open.delete(p.id)) open.add(p.id); draw(p.id); }, 'data-id': p.id },
          el('span', {}, el('b', { text: p.name }), el('span', { class: 'v', text: note })), p.description ? el('span', { class: 'd', text: p.description }) : null),
        act, has && mine && !(browse && !p.update) && busy?.id !== p.id ? menu(p) : null),
      on ? el('div', { class: 'plug-info' }, el('dl', {}, ...facts.flatMap(([k, v]) => [el('dt', { text: k }), el('dd', { text: v })])),
        p.homepage ? el('button', { text: '홈페이지 열기', 'data-tip': p.homepage, onclick: () => window.open(p.homepage) }) : null) : null);
  };
  const group = (title, ps) => (ps.length ? [title ? el('div', { class: 'look-label', text: title }) : null, el('div', { class: 'plug-list' }, ...ps.map((p) => row(p)))] : []).filter(Boolean);
  const find = el('input', { type: 'search', placeholder: '이름이나 설명으로 찾기', 'aria-label': '플러그인 찾기', autocomplete: 'off', spellcheck: 'false', oninput: () => { limit = 100; draw(); } });
  const browse = () => {
    const q = find.value.trim().toLowerCase(), hit = all().filter((p) => !p.gone && (!q || `${p.name} ${p.description} ${p.market}`.toLowerCase().includes(q)));
    const n = new Map(); for (const p of hit) n.set(catOf(p), (n.get(catOf(p)) || 0) + 1);
    const chip = (c, k) => el('button', { class: cat === c ? 'on' : '', 'aria-pressed': String(cat === c), onclick: () => { cat = c; limit = 100; draw(); } }, c || '전체', el('em', { text: k }));
    chips.replaceChildren(chip('', hit.length), ...[...Object.values(PLUGIN_CATS), '기타'].filter((c) => n.has(c) || c === cat).map((c) => chip(c, n.get(c) || 0)));
    const ps = cat ? hit.filter((p) => catOf(p) === cat) : hit;
    list.replaceChildren(ps.length ? el('div', { class: 'plug-list' }, ...ps.slice(0, limit).map((p) => row(p, true))) : el('p', { class: 'hint', text: '맞는 플러그인이 없습니다.' }),
      ...(ps.length > limit ? [el('button', { class: 'plug-next', text: `더 보기 (${ps.length - limit}개 남음)`, onclick: () => { limit += 100; draw(); } })] : []));
  };
  const add = el('input', { 'aria-label': '마켓플레이스 주소', autocomplete: 'off', spellcheck: 'false', onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing) addMarket(); },
    placeholder: 'https://… · git@호스트:경로 · owner/repo' });
  const addMarket = async () => {
    if (!add.value.trim() || busy) return;
    busy = { id: '', text: '' }; say('마켓플레이스를 추가하는 중…'); draw();
    try { await api.pluginAddMarket({ profile: pluginProfile, source: add.value }); add.value = ''; busy = null; await load(false); say('마켓플레이스를 추가했습니다'); }
    catch (e) { busy = null; draw(); say(`실패 :: ${errText(e)}`, true); }
  };
  const VIEW = {
    installed: () => { const ps = all().filter((p) => p.installed !== null), up = ps.filter((p) => p.update); return ps.length ? [...group(`업데이트 ${up.length}개`, up), ...group(up.length ? '최신 버전' : '', ps.filter((p) => !p.update))]
      : [el('p', { class: 'hint', text: '설치한 플러그인이 없습니다. 「둘러보기」에서 찾아 설치하세요.' })]; },
    browse: () => { browse(); return [find, chips, list]; },
    markets: () => { const ms = last.markets.filter((m) => !m.gone); return [
      ms.length ? el('div', { class: 'plug-list' }, ...ms.map((m) => el('div', { class: 'plug-row' }, el('div', { class: 'plug-line' }, el('div', { class: 'plug-main' }, el('span', {}, el('b', { text: m.name }), el('span', { class: 'v', text: `플러그인 ${m.plugins.filter((p) => !p.gone).length}개` })), el('span', { class: 'd', text: m.source })))))) : el('p', { class: 'hint', text: '등록된 마켓플레이스가 없습니다.' }),
      el('div', { class: 'look-label', text: '마켓플레이스 추가' }), el('div', { class: 'ccmy-note-add' }, add, el('button', { text: '추가', disabled: busy ? '' : null, onclick: addMarket })),
      el('p', { class: 'hint', text: '비공개 저장소는 이 PC 의 git 자격 증명 · ssh 키로 받습니다. 인증을 묻는 창은 띄우지 않으니, 실패하면 터미널에서 git clone 이 되는지 먼저 확인하세요.' })]; },
  };
  const draw = (focusId) => {
    const ps = all(), count = { installed: ps.filter((p) => p.installed !== null).length, browse: ps.filter((p) => !p.gone).length, markets: (last?.markets || []).filter((m) => !m.gone).length };
    tabs.replaceChildren(...[['installed', '설치됨'], ['browse', '둘러보기'], ['markets', '마켓플레이스']].map(([id, name]) => el('button', { role: 'tab', 'aria-selected': String(pluginTab === id), onclick: () => { pluginTab = id; say(''); draw(); } }, name, last ? el('em', { text: count[id] }) : null)));
    if (pick) pick.disabled = !!busy;
    if (!last) return;
    const typing = [find, add].includes(document.activeElement) ? document.activeElement : null, now = VIEW[pluginTab]();
    if (now.length !== body.children.length || now.some((x, i) => x !== body.children[i])) body.replaceChildren(...now); // 둘러보기 keeps its field in place, so typing (한글 조합) is not cut
    typing?.isConnected && typing !== document.activeElement && typing.focus();
    if (focusId) [...body.querySelectorAll('.plug-main')].find((b) => b.dataset.id === focusId)?.focus();
  };
  const load = async (refresh) => {
    const my = ++asked, profile = pluginProfile;
    state.textContent = refresh ? '새 버전 확인 중…' : '읽는 중…';
    try {
      const r = await api.pluginsList({ profile, refresh }); if (my !== asked) return; // another profile or a newer read is on its way
      last = r; draw(); state.textContent = refresh ? '방금 확인함' : '';
      if (r.errors.length) say(`일부 마켓플레이스를 받아 오지 못했습니다 :: ${r.errors.join(' · ')}`, true);
    } catch (e) { if (my === asked) { state.textContent = ''; say(errText(e), true); } }
  };
  const DO = { install: '설치', update: '업데이트', enable: '켜기', disable: '끄기', uninstall: '삭제' };
  const run = async (p, action) => {
    const profile = pluginProfile; asked++; // a check still running would bring back the state from before this
    busy = { id: p.id, text: `${DO[action]} 중…` }; say(''); state.textContent = ''; draw();
    try {
      await (action === 'install' ? api.pluginInstall({ profile, id: p.id }) : action === 'update' ? api.pluginUpdate({ profile, id: p.id }) : api.pluginChange({ profile, id: p.id, action }));
      busy = null; await load(false); say(`${p.name} ${DO[action]} 완료. 새로 시작하는 세션부터 적용됩니다.`);
    } catch (e) { busy = null; draw(); say(`${p.name} ${DO[action]} 실패 :: ${errText(e)}`, true); }
  };
  const profs = (S.profiles || []).filter((p) => !p.remote); // 원격 PC 설치는 아직 없음
  if (!profs.some((p) => p.id === pluginProfile)) pluginProfile = 'default';
  const pick = profs.length > 1 ? el('select', { 'aria-label': '프로필', onchange: (e) => { pluginProfile = e.target.value; last = null; open.clear(); say(''); body.replaceChildren(); draw(); load(false).then(() => load(true)); } },
    ...profs.map((p) => el('option', { value: p.id, text: p.id === 'default' ? 'Claude (기본)' : p.name, selected: p.id === pluginProfile ? '' : null }))) : null;
  draw(); load(false).then(() => { if (!busy) load(true); }); // 먼저 이 PC 에 받아 둔 목록으로 그리고, 마켓을 받아 온 뒤 다시
  return el('div', { class: 'plug' }, el('div', { class: 'plug-top' }, tabs, state, el('button', { class: 'plug-check', text: '다시 확인', onclick: () => { if (!busy) load(true); } }), pick), msg, body,
    el('p', { class: 'hint', text: '바뀐 내용은 새로 시작하는 Claude Code 세션부터 적용됩니다. 프로필마다 따로 설치됩니다.' }));
}
function machinesPage() {
  const copyBtn = (t) => el('button', { text: '복사', onclick: () => navigator.clipboard.writeText(t).catch(() => {}) });
  const row = (state, label, ...rest) => el('div', { class: 'ccmy-note' }, el('span', { class: 'ccmy-tag' + (state === true ? '' : state === false ? ' off' : ' wait'), text: state === true ? '됨' : state === false ? '안 됨' : state }), typeof label === 'string' ? el('span', { text: label }) : label, ...rest);
  const errText = (e) => String(e?.message || e).replace(/^.*?Error: /, '');
  // A. this PC as a remote PC
  const self = el('div', { class: 'ccmy-notes' }), keyMsg = el('span', { class: 'hint' });
  const keyIn = el('input', { placeholder: '등록할 PC 의 공개키 (ssh-ed25519 AAAA… 이름) 를 붙여 넣고 Enter', autocomplete: 'off', onkeydown: async (e) => {
    if (e.key !== 'Enter' || e.isComposing || !keyIn.value.trim()) return;
    try { const r = await api.machineAuthorize(keyIn.value); keyMsg.textContent = r.added ? '추가했습니다. 그 PC 에서 이 PC 를 등록하세요.' : '이미 들어 있는 키입니다.'; keyIn.value = ''; } catch (err) { keyMsg.textContent = errText(err); }
  } });
  const selfP = api.machineSelf();
  selfP.then((r) => self.replaceChildren(...[ // replaceChildren would print a null as text
    row(r.ssh, '원격 로그인 (SSH)', r.ssh ? null : el('button', { text: r.platform === 'darwin' ? '설정 열기' : '안내', onclick: () => (r.platform === 'darwin' ? api.machineOpenSharing() : alert('sshd (OpenSSH 서버) 를 켜 주세요')) })),
    row(!!r.node, r.node ? `Node · ${r.node}` : 'Node (brew install node 등으로 설치)'),
    row(!!r.claude, r.claude ? `Claude Code · ${r.claude}` : 'Claude Code'),
    r.daemon.needed ? row(r.daemon.installed && r.daemon.loaded ? true : '처음에', '데몬 서비스 (로그인 세션에서 Claude 데몬 · 키체인)', r.daemon.installed ? null : el('span', { class: 'hint', text: '원격에서 처음 세션을 켤 때 설치' })) : null,
    el('div', { class: 'ccmy-note' }, el('span', { class: 'ccmy-tag wait', text: '주소' }), el('span', { text: `${r.user}@${r.host}` }), copyBtn(`${r.user}@${r.host}`)),
    r.tailscale ? el('div', { class: 'ccmy-note' }, el('span', { class: 'ccmy-tag wait', text: 'Tailscale' }), el('span', { text: `${r.user}@${r.tailscale}` }), copyBtn(`${r.user}@${r.tailscale}`)) : null,
  ].filter(Boolean))).catch((e) => self.replaceChildren(el('p', { class: 'hint', text: errText(e) })));
  // B. other PCs
  const mine = el('div', { class: 'ccmy-notes' }), list = el('div', { class: 'ccmy-notes' }), addMsg = el('span', { class: 'hint' });
  const showKey = (k) => mine.replaceChildren(k ? el('div', { class: 'ccmy-note' }, el('span', { class: 'ccmy-tag wait', text: '내 공개키' }), el('span', { text: k.length > 70 ? k.slice(0, 40) + '…' + k.slice(-24) : k, title: k }), copyBtn(k))
    : el('div', { class: 'ccmy-note' }, el('span', { class: 'ccmy-tag off', text: '없음' }), el('span', { text: '이 PC 에 ssh 키가 없습니다' }), el('button', { text: '키 만들기', onclick: async () => { try { showKey(await api.machineKeygen()); } catch (e) { alert(errText(e)); } } })));
  selfP.then((r) => showKey(r.pubKey)).catch(() => showKey(''));
  let editing = false; // a row's address is being changed: status redraws wait, or the field would lose its text and focus
  const TAIL_NO = { missing: 'Tailscale 이 설치되어 있지 않습니다.', off: '이 PC 의 Tailscale 이 꺼져 있습니다.' };
  const tailPick = (box, pick) => el('button', { text: 'Tailscale 에서 찾기', onclick: async () => { // this tailnet's Macs · Linux PCs as buttons
    box.replaceChildren(el('span', { class: 'hint', text: '찾는 중…' }));
    const t = await api.machineTailnet().catch(() => ({ state: 'missing', peers: [] }));
    box.replaceChildren(...(t.peers.length ? t.peers.map((p) => el('button', { text: `${p.name || p.dns} · ${p.online ? '켜짐' : '꺼짐'}`, 'data-tip': `${p.ip} · ${p.os}`, onclick: () => { pick(p); box.replaceChildren(); } })) : [el('span', { class: 'hint', text: TAIL_NO[t.state] || 'Tailscale 에 다른 Mac · Linux PC 가 없습니다.' })]));
  } });
  const retarget = (m) => (e) => { // the same PC at another address (.local at home ↔ Tailscale): its name, sessions and tabs stay
    editing = true;
    const msg = el('div', { class: 'hint' }), peers = el('div', { class: 'ccmy-note-add', style: 'flex-wrap:wrap' }), inp = el('input', { value: [m.target, ...m.alts].join(', '), autocomplete: 'off', spellcheck: 'false', 'aria-label': `${m.name} 의 주소 (여러 개는 쉼표로)`, 'data-own-esc': '' });
    const done = async (ms) => { editing = false; fill(ms || (await api.machines())); };
    const save = async () => { try { await done(await api.machineRetarget(m.name, inp.value)); } catch (err) { msg.textContent = errText(err); } };
    inp.onkeydown = (ev) => { if (ev.isComposing) return; if (ev.key === 'Enter') save(); else if (ev.key === 'Escape') { ev.preventDefault(); done(); } }; // Escape cancels the edit, not the settings window (data-own-esc)
    e.currentTarget.closest('.ccmy-note').replaceChildren(el('span', { class: 'ccmy-tag wait', text: m.name }),
      el('div', { style: 'flex:1;min-width:0' }, inp, el('div', { class: 'hint', text: '여러 개는 쉼표로 · 안 되면 다음 주소로 연결합니다' }), peers, msg),
      tailPick(peers, (p) => { if (!inp.value.includes(p.ip)) inp.value = [inp.value.trim().replace(/,$/, ''), (m.target.includes('@') ? m.target.split('@')[0] + '@' : '') + p.ip].filter(Boolean).join(', '); inp.focus(); }),
      el('button', { class: 'primary', text: '저장', onclick: save }), el('button', { text: '취소', onclick: () => done() }));
    inp.focus(); inp.select();
  };
  const fill = (ms) => {
    if (!list.isConnected && list.dataset.drawn) return off(); // the page was closed or switched
    if (editing) return;
    list.dataset.drawn = '1';
    list.replaceChildren(...(ms.length ? ms.map((m) => row(m.status === 'online' ? true : ['auth', 'node', 'error', 'offline'].includes(m.status) ? false : MACHINE_ST[m.status] || m.status,
      el('span', {}, `${m.name} · ${m.at || m.target}${m.tail ? ' (Tailscale)' : ''}${m.alts.length ? ` · 주소 ${m.alts.length + 1}개` : ''}${m.info ? ` · ${m.info.platform === 'darwin' ? 'macOS' : m.info.platform} · Claude ${m.info.cliVersion || '?'}` : ''}`, // the error goes under the name: beside it, it squeezed the name to one letter a line
        m.status === 'online' ? null : el('div', { class: 'hint', text: m.status === 'auth' ? '이 PC 의 공개키를 그 PC 에 추가하세요'
          : (MACHINE_ST[m.status] || '') + (m.error ? ` :: ${m.error}` : '') + (/No route to host/i.test(m.error) ? ' :: 같은 네트워크인지, 그리고 이 Mac 의 시스템 설정 › 개인정보 보호 및 보안 › 로컬 네트워크에서 Claude Code Manager 가 켜져 있는지 확인하세요' : '') })),
      el('button', { text: '주소', 'data-tip': `${[m.target, ...m.alts].join(' → ')} · 바꾸거나 더하기 (이름 · 세션 · 탭은 그대로)`, onclick: retarget(m) }),
      el('button', { text: '다시 연결', onclick: async () => fill(await api.machineReconnect(m.name)) }),
      el('button', { class: 'x', text: '×', 'aria-label': '삭제', 'data-tip': '등록 삭제 (그 PC 의 세션은 그대로)', onclick: async () => { if (confirm(`${m.name} 등록을 지울까요? 그 PC 의 세션은 그대로 남습니다.`)) fill(await api.machineRemove(m.name)); } })))
      : [el('p', { class: 'hint', text: '등록한 PC 가 없습니다.' })]));
  };
  const off = api.onMachinesChanged(fill);
  api.machines().then(fill);
  const nameIn = el('input', { placeholder: '이름 (예: mini)', maxlength: '24', style: 'width:130px;flex:none' });
  const targetIn = el('input', { placeholder: '주소 (사용자@호스트 · 예: me@mac-mini.local)', autocomplete: 'off' });
  const found = el('div', { class: 'ccmy-note-add', style: 'flex-wrap:wrap' });
  const find = tailPick(found, async (p) => { // the user name there is a guess: this PC's
    const u = (await selfP.catch(() => null))?.user || '';
    targetIn.value = `${u}@${p.ip}`; if (!nameIn.value) nameIn.value = p.dns.split('.')[0].replace(/[^a-z0-9_-]/g, '').slice(0, 24);
    addMsg.textContent = '그 PC 의 사용자 이름이 다르면 @ 앞을 고친 뒤 등록하세요.'; targetIn.focus(); targetIn.setSelectionRange(0, u.length);
  });
  const add = async () => { try { fill(await api.machineAdd(nameIn.value, targetIn.value)); nameIn.value = targetIn.value = ''; addMsg.textContent = ''; } catch (e) { addMsg.textContent = errText(e); } };
  targetIn.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) add(); };
  return el('div', {},
    el('div', { class: 'look-label', text: '이 PC 를 원격 PC 로' }),
    el('p', { class: 'hint', text: '다른 PC 의 CCM 이 이 PC 에 ssh 로 들어와 이 PC 의 세션을 보고 켭니다. 아래가 모두 「됨」이고, 등록하는 PC 의 공개키를 추가하면 됩니다. 이 PC 에 로그인되어 있어야 합니다 (화면 잠금은 괜찮음).' }),
    self, el('div', { class: 'ccmy-note-add' }, keyIn), keyMsg,
    el('div', { class: 'look-label', text: '다른 PC 등록' }),
    el('p', { class: 'hint', text: '1) 내 공개키를 복사해 그 PC 의 「이 PC 를 원격 PC 로」에 추가  2) 이름과 그 PC 에 보이는 주소로 등록. 같은 Wi-Fi 면 .local 주소, 다른 네트워크면 Tailscale 주소를 씁니다 (한 번 연결되면 그 PC 의 Tailscale 주소를 알아 두고, .local 이 안 될 때 그쪽으로 연결합니다). 그 PC 의 세션은 이름 앞에 @이름 이 붙어 목록에 함께 나옵니다.' }),
    mine, list, el('div', { class: 'ccmy-note-add' }, nameIn, targetIn, find, el('button', { text: '등록', onclick: add })), found, addMsg,
    el('p', { class: 'hint', text: '세션은 그 PC 에서 돌고, 이 앱을 닫아도 계속됩니다. 터미널 · 대화 · 폰 원격은 그대로 쓸 수 있고, 폴더 트리 · 통계 · 메모리는 이 PC 의 것만 보입니다.' }));
}
function closeLook() { const d = $('#term-look'); if (d) { if (d.open) d.close(); d.remove(); } }
// 설정: a large centred modal — pages down the left in four groups (화면 | 알림 · CCMy | 연결 | 앱), the chosen one on the right
// a number field bound to LOOK[key], clamped to lo…hi
const lookNum = (key, def, lo, hi, step) => el('input', { type: 'number', min: String(lo), max: String(hi), step: String(step), value: String(LOOK[key] || def), onchange: (e) => { const n = Number(e.target.value); LOOK[key] = Number.isFinite(n) && n >= lo ? Math.min(n, hi) : def; e.target.value = String(LOOK[key]); applyLook(); } });
function openLook(page) {
  if ($('#term-look')) return closeLook();
  const fonts = FONT_CANDIDATES.filter(hasFont);
  const known = !LOOK.font || LOOK.font === 'ui-monospace' || fonts.includes(LOOK.font);
  const sel = el('select', { onchange: () => { if (sel.value === '__custom') { custom.hidden = false; custom.focus(); return; } custom.hidden = true; LOOK.font = sel.value; applyLook(); } },
    el('option', { value: '', text: '기본 (D2Coding → Menlo)' }),
    el('option', { value: 'ui-monospace', text: '시스템 고정폭 (macOS: SF Mono)', style: 'font-family:ui-monospace' }),
    ...fonts.map((f) => el('option', { value: f, text: f, style: `font-family:"${f}"` })),
    el('option', { value: '__custom', text: '직접 입력…' }));
  sel.value = known ? LOOK.font : '__custom';
  const custom = el('input', { class: 'look-custom', placeholder: '폰트 이름 (설치된 글꼴)', value: known ? '' : LOOK.font, hidden: known ? '' : null,
    onchange: () => { LOOK.font = custom.value.trim(); applyLook(); } });
  const size = el('input', { type: 'number', min: '9', max: '24', step: '1', value: String(LOOK.size), class: 'look-size', oninput: () => { const n = Number(size.value); if (n >= 9 && n <= 24) { LOOK.size = n; applyLook(); } } });
  const pct = el('span', { class: 'look-unit', text: `${Math.round(LOOK.alpha * 100)}%` });
  const alpha = el('input', { type: 'range', min: '30', max: '100', step: '5', value: String(Math.round(LOOK.alpha * 100)), class: 'look-alpha', oninput: () => { LOOK.alpha = Number(alpha.value) / 100; pct.textContent = `${alpha.value}%`; applyLook(); } });
  const PAGES = [
    ['app', '앱 테마', () => el('div', { class: 'theme-list' }, ...APP_THEMES.map((a) => el('div', { class: 'theme-row glass' + (a.id === LOOK.app ? ' sel' : ''), 'data-app': a.id, onclick: () => { LOOK.app = a.id; applyLook(); } },
      uiSwatch(a), el('span', { class: 'theme-name', text: a.name }))))],
    ['surface', '카드 스타일', () => el('div', { class: 'theme-list' }, ...SURFACES.map((x) => el('div', { class: 'theme-row glass' + (x.id === LOOK.surface ? ' sel' : ''), 'data-surface': x.id, onclick: () => { LOOK.surface = x.id; applyLook(); } },
      el('span', { class: `surf-swatch ${x.id}` }, el('i'), el('i')), el('span', {}, el('span', { class: 'theme-name', text: x.name }), el('span', { class: 'theme-hint', text: x.hint })))))],
    ['termTheme', '터미널 테마', () => el('div', { class: 'theme-list' }, ...TERM_THEMES.map((t) => el('div', { class: 'theme-row glass' + (t.id === LOOK.theme ? ' sel' : ''), 'data-id': t.id, onclick: () => { LOOK.theme = t.id; applyLook(); } },
      swatch(t), el('span', { class: 'theme-name', text: t.name }))))],
    ['term', '터미널 글꼴 · 투명도', () => el('div', {},
      el('div', { class: 'look-row' }, el('span', { class: 'look-label', text: '글꼴' }), sel, size, el('span', { class: 'look-unit', text: 'px' })),
      custom,
      isMac ? el('div', { class: 'look-row', 'data-tip': '터미널 배경만 투명해지고 글자는 그대로입니다 · 뒤 창이 비쳐 보임' }, el('span', { class: 'look-label', text: '투명도' }), alpha, pct) : null,
      el('p', { class: 'hint', text: '글꼴과 크기는 모든 터미널(Claude · 셸)에 바로 적용됩니다.' }),
      el('label', { class: 'look-check' }, el('input', { type: 'checkbox', checked: LOOK.leftGuard === 'off' ? null : '', onchange: (e) => { LOOK.leftGuard = e.target.checked ? 'on' : 'off'; applyLook(); } }), ' 빈 입력창에서 ← 막기'),
      el('p', { class: 'hint', text: 'Claude Code는 입력창이 비어 있을 때 ← 를 누르면 세션을 백그라운드로 넘기고 agents 화면을 엽니다. 켜 두면(기본) 아무것도 치지 않은 상태의 ← 를 보내지 않습니다. 글자를 친 뒤, ↑ 로 이전 입력을 불러온 뒤, / 명령 뒤의 ← 는 그대로 갑니다. agents 화면이 필요하면 /background 를 쓰세요.' }),
      el('label', { class: 'look-check' }, el('input', { type: 'checkbox', id: 'look-clicks', checked: LOOK.termClicks === 'on' ? '' : null, onchange: (e) => { LOOK.termClicks = e.target.checked ? 'on' : 'off'; applyLook(); } }), ' 마우스 클릭을 Claude 터미널에 전달'),
      el('p', { class: 'hint', text: '꺼 두면(기본) 클릭이 Claude 화면의 메뉴를 열지 않습니다. 예전엔 상태줄을 클릭하면 백그라운드 에이전트 목록이 열려 거기서 입력한 프롬프트가 새 세션 "(2)"로 가곤 했습니다. 휠 스크롤은 그대로 전달됩니다.' }),
      el('label', { class: 'look-check' }, el('input', { type: 'checkbox', id: 'look-gpu', checked: LOOK.gpu === 'off' ? null : '', onchange: (e) => { LOOK.gpu = e.target.checked ? 'on' : 'off'; applyLook(); } }), ' 터미널을 GPU로 그리기'),
      el('p', { class: 'hint', text: '켜 두면(기본) 화면에 보이는 터미널을 GPU로 그려 CPU를 덜 씁니다. 글자가 깨지거나 이상하게 보이면 끄세요.' }))],
    ['notify', '알림', () => el('div', {},
      el('label', { class: 'look-check' }, el('input', { type: 'checkbox', checked: LOOK.doneNotify === 'off' ? null : '', onchange: (e) => { LOOK.doneNotify = e.target.checked ? 'on' : 'off'; applyLook(); } }), ' 작업이 끝나면 알림'),
      el('p', { class: 'hint', text: '10초 넘게 작업하던 세션이 멈추면 소리와 함께 알립니다. 지금 보고 있는 세션은 알리지 않습니다. 입력 대기 알림은 항상 켜져 있습니다.' }),
      el('div', { class: 'look-label', text: 'CCMy 알림' }),
      el('label', { class: 'look-check' }, el('input', { type: 'checkbox', checked: LOOK.ccmySound === 'off' ? null : '', onchange: (e) => { LOOK.ccmySound = e.target.checked ? 'on' : 'off'; applyLook(); if (e.target.checked) ccmyRing(); } }), ' 알림 소리'),
      el('p', { class: 'hint', text: '입력 대기 · 작업 완료 알림이 오면 버블이 커졌다 돌아오면서 소리를 냅니다. 켜 두면 시스템 알림의 소리는 끄고 이 소리만 냅니다. 끄면 버블만 움직입니다.' }),
      el('label', { class: 'look-check' }, el('input', { type: 'checkbox', checked: LOOK.ccmyWatch === 'off' ? null : '', onchange: (e) => { LOOK.ccmyWatch = e.target.checked ? 'on' : 'off'; applyLook(); } }), ' 막힌 세션 · 사용량 감시'),
      el('label', { class: 'look-field' }, '진전 없음 알림', lookNum('ccmyStall', 15, 3, 120, 1), '분'),
      el('label', { class: 'look-field' }, '사용량 경고', lookNum('ccmyUsagePct', 90, 50, 99, 1), '%'),
      el('p', { class: 'hint', text: '작업 중인 세션이 이 시간 동안 아무것도 쓰지 않으면(멈춘 명령, 끝나지 않는 반복) 알립니다. 5시간 · 7일 사용량이 이 비율을 넘으면 창마다 한 번 알립니다. 5시간 사용량이 95%를 넘으면 이어서 진행은 스스로 답하지 않습니다.' }),
      el('div', { class: 'look-label', text: '자리 비움 알림' }),
      (() => { const msg = el('span', { class: 'hint' }); const url = el('input', { type: 'password', placeholder: 'https:' + '/' + '/hooks.slack.com/services/…', value: LOOK.ccmyHook || '', autocomplete: 'off', onchange: (e) => { LOOK.ccmyHook = e.target.value.trim(); applyLook(); } });
        return el('div', {}, el('div', { class: 'ccmy-note-add' }, url, el('button', { text: '시험 전송', onclick: async () => { msg.textContent = '보내는 중…'; try { const r = await api.ccmyAway({ url: url.value.trim(), text: 'CCMy :: 시험 알림입니다', force: true }); msg.textContent = r.sent ? '보냈습니다' : `실패 (응답 ${r.status})`; } catch (e) { msg.textContent = '실패: ' + String(e.message).replace(/^.*?Error: /, ''); } } })), msg); })(),
      el('label', { class: 'look-field' }, '자리 비움 기준', lookNum('ccmyHookIdle', 3, 1, 120, 1), '분'),
      el('label', { class: 'look-check' }, el('input', { type: 'checkbox', checked: LOOK.ccmyHookBody === 'on' ? '' : null, onchange: (e) => { LOOK.ccmyHookBody = e.target.checked ? 'on' : 'off'; applyLook(); } }), ' 세션의 질문 · 작업 내용도 함께 보내기'),
      el('p', { class: 'hint', text: '웹훅 주소(Slack 수신 웹훅 형식, { "text": … })를 넣으면 CCMy 알림을 그 주소로도 보냅니다. 키보드 · 마우스를 이 시간 동안 건드리지 않았을 때만 보냅니다. 기본은 "입력 대기 :: 세션 이름" 한 줄만 나가고, 위 항목을 켜면 질문이나 작업 내용 300자까지 함께 나갑니다. 주소는 이 PC에만 저장됩니다. 비워 두면 아무것도 보내지 않습니다.' }),
      el('div', { class: 'look-label', text: '폰 원격 (QuantumMate 모바일)' }),
      el('label', { class: 'look-check' }, el('input', { type: 'checkbox', checked: LOOK.remote === 'on' ? '' : null, onchange: async (e) => { LOOK.remote = e.target.checked ? 'on' : 'off'; applyLook(); await api.remoteSet(LOOK.remote === 'on').catch(() => {}); } }), ' 폰에서 세션 보기 · 지시 받기'),
      el('p', { class: 'hint', text: '켜 두면 15초마다 세션 목록(이름 · 폴더 이름 · 상태 · 질문)을 QuantumMate 서버에 올리고, 입력 대기 · 작업 완료를 QuantumMate 알림으로 보냅니다. 폰 앱에서 보낸 지시는 실행 중인 백그라운드 세션에만 입력되고, 입력될 때 이 Mac 에 알림이 뜹니다. 10분 넘게 지난 지시는 버립니다. QuantumMate 팀앱에 로그인되어 있어야 합니다.' }))],
    ['ccmy', 'CCMy', () => el('div', {},
      el('label', { class: 'look-check' }, el('input', { type: 'checkbox', checked: LOOK.ccmy === 'off' ? null : '', onchange: (e) => { LOOK.ccmy = e.target.checked ? 'on' : 'off'; applyLook(); ccmyApplyLook(); } }), ' CCMy 버블 표시'),
      el('p', { class: 'hint', text: '화면 구석에 떠 있는 에이전트입니다. 세션 상태를 묻거나 세션에 시킬 일을 말하면 대신 확인하고 전달합니다. 끌어서 옮길 수 있습니다.' }),
      el('label', { class: 'look-check' }, el('input', { type: 'checkbox', checked: LOOK.ccmyBrief === 'off' ? null : '', onchange: (e) => { LOOK.ccmyBrief = e.target.checked ? 'on' : 'off'; applyLook(); } }), ' 알림이 오면 세션을 읽고 요약'),
      el('p', { class: 'hint', text: '입력 대기 · 작업 완료가 생기면 CCMy가 그 세션의 최근 대화를 읽고 무슨 일인지 알려 줍니다. 알림마다 토큰을 조금 씁니다. 꺼도 대화는 할 수 있습니다.' }),
      el('label', { class: 'look-field' }, '모델', el('select', { onchange: (e) => { LOOK.ccmyModel = e.target.value; applyLook(); ccmyApplyLook(true); } }, // a <select>, not a datalist: select.js themes its list
        ...[...new Set(['haiku', 'sonnet', 'opus', 'fable', ccmyModel()])].map((m) => el('option', { value: m, text: m === 'haiku' ? 'haiku (기본)' : m, selected: m === ccmyModel() ? '' : null })))),
      el('p', { class: 'hint', text: '기본은 haiku 입니다. sonnet · opus · fable 은 판단이 낫지만 알림 요약마다 드는 토큰이 늘어납니다. 바꾸면 CCMy와의 대화가 새로 시작됩니다.' }),
      el('div', { class: 'look-label', text: '캐릭터' }),
      el('div', { class: 'ccmy-pick' }, ...Object.entries(CCMY_CHARS).map(([id, [name]]) => { const b = el('button', { type: 'button', class: id === ccmyChar() ? 'sel' : '', 'data-id': id, onclick: () => { LOOK.ccmyChar = id; applyLook(); ccmyApplyLook(); for (const x of b.parentNode.children) x.classList.toggle('sel', x === b); } }, el('span', { text: name })); b.insertAdjacentHTML('afterbegin', ccmyCharSvg(id)); return b; })))],
    ['ccmyAuto', '이어서 진행', () => { const num = lookNum;
      return el('div', {},
        el('p', { class: 'hint', text: '세션 탭을 우클릭해 「CCMy 이어서 진행…」을 켜면, 그 세션이 멈출 때마다 CCMy가 대화를 읽고 목표 안에서 답을 보내 작업을 이어 가게 합니다. 여기서는 그 기본값을 정합니다. 횟수와 시간은 켤 때마다 세션별로 바꿀 수 있습니다.' }),
        el('label', { class: 'look-field' }, '결정 모델', el('select', { onchange: (e) => { LOOK.ccmyAutoModel = e.target.value; applyLook(); api.ccmyClose('auto'); } },
          ...[...new Set(['haiku', 'sonnet', 'opus', 'fable', ccmyAutoModel()])].map((m) => el('option', { value: m, text: m === 'sonnet' ? 'sonnet (기본)' : m, selected: m === ccmyAutoModel() ? '' : null })))),
        el('p', { class: 'hint', text: '보낼지 · 사용자에게 넘길지를 판단하는 모델입니다. 대화용 모델(설정 › CCMy)과 따로 둡니다. 판단이 틀리면 세션이 엉뚱한 방향으로 가므로 sonnet 이상을 권합니다.' }),
        el('label', { class: 'look-field' }, '자동 전송 횟수', num('ccmyAutoMax', 5, 1, 30, 1), '회'),
        el('p', { class: 'hint', text: '한 세션에 CCMy가 스스로 보낼 수 있는 답의 수입니다 (1 ~ 30). 다 쓰면 이어서 진행이 꺼지고 알림으로 돌아갑니다.' }),
        el('label', { class: 'look-field' }, '시간', num('ccmyAutoHours', 2, 0.25, 24, 0.25), '시간'),
        el('p', { class: 'hint', text: '켠 뒤 이 시간이 지나면 꺼집니다 (0.25 ~ 24).' }),
        el('p', { class: 'hint', text: '바꿀 수 없는 것 :: 머지 · 푸시 · 배포 · 릴리스 · 삭제 · 결제 · 외부 전송에 관한 질문과 권한 승인 메뉴에는 답하지 않고 항상 알림으로 넘깁니다. 앱을 다시 켜도 켜 둔 이어서 진행은 남은 횟수 · 시간과 함께 이어집니다.' })); }],
    ['ccmyMem', '기억', () => { // CCMy's memory folder (src/ccmymem.js): the notes it follows, and the work journal switch
      const list = el('div', { class: 'ccmy-notes' }), where = el('code', {});
      const scope = el('select', {}, el('option', { value: '', text: '전체' }), ...[...new Set(S.sessions.filter((x) => S.tabs.includes(x.sessionId) && x.cwd).map((x) => x.cwd))].map((c) => el('option', { value: c, text: c.split('/').pop() })));
      const fill = async () => { const r = await api.ccmyNotes(); where.textContent = r.home;
        list.replaceChildren(...(r.notes.length ? r.notes.map((n) => el('div', { class: 'ccmy-note' }, el('span', { class: 'ccmy-tag', text: n.scope.split('/').pop(), 'data-tip': n.scope }), el('span', { text: n.text }), el('button', { class: 'x', text: '×', 'aria-label': '지우기', onclick: async () => { await api.ccmyNoteDel(n.text, n.scope); fill(); } })))
          : [el('p', { class: 'hint', text: '저장된 지침이 없습니다. CCMy에게 "앞으로 답은 세 줄 이내로 해, 기억해"처럼 말하거나 아래에 직접 적어 주세요.' })])); };
      const text = el('input', { placeholder: '지침을 쓰고 Enter', maxlength: '300', onkeydown: async (e) => { if (e.key !== 'Enter' || e.isComposing || !text.value.trim()) return; try { await api.ccmyNoteAdd(text.value, scope.value); text.value = ''; } catch (err) { alert(String(err.message).replace(/^.*?Error: /, '')); } fill(); } });
      fill();
      return el('div', {},
        el('p', { class: 'hint' }, 'CCMy가 앱을 다시 켜도 기억하는 것들입니다. 폴더 ', where, ' 에 일반 글 파일로 있어 직접 열어 고칠 수 있습니다. ', el('button', { text: '폴더 열기', onclick: () => api.ccmyOpenHome() })),
        el('div', { class: 'look-label', text: '지침' }), list,
        el('div', { class: 'ccmy-note-add' }, scope, text),
        el('p', { class: 'hint', text: '「전체」 지침은 항상, 폴더 지침은 그 폴더의 세션을 다룰 때(이어서 진행 포함) 따릅니다. 대화에서 저장할 때는 저장 버튼을 눌러야 들어갑니다. 지침으로도 이어서 진행의 금지 항목은 풀리지 않습니다.' }),
        el('label', { class: 'look-check' }, el('input', { type: 'checkbox', checked: LOOK.ccmyJournal === 'off' ? null : '', onchange: (e) => { LOOK.ccmyJournal = e.target.checked ? 'on' : 'off'; applyLook(); } }), ' 작업 일지 쓰기'),
        el('p', { class: 'hint', text: '10초 넘게 작업한 세션이 멈출 때마다 한 일을 한 줄로 요약해 날짜별 파일(journal 폴더)에 적습니다. CCMy에게 "어제 뭐 했지", "이번 주 한 일 정리해줘"라고 물으면 이 일지로 답합니다. 한 줄마다 haiku 를 한 번 부릅니다.' })); }],
    ...(LAB_ON.has('browser') ? [['accounts', '브라우저', accountsPage]] : []),
    ...(LAB_ON.has('remote') ? [['machines', '원격 PC', machinesPage]] : []),
    ['lab', '실험 기능', () => { // features still being verified: off until their code is entered (src/lab.js)
      const list = el('div', { class: 'ccmy-notes' }), msg = el('span', { class: 'hint' });
      const fill = (items) => (LAB_ON = new Set(items.map((x) => x.id)), list).replaceChildren(...items.map((x) => el('div', { class: 'ccmy-note' }, el('span', { class: 'ccmy-tag', text: '켜짐' }), el('span', { text: x.name }), el('button', { class: 'x', text: '×', 'aria-label': '끄기', 'data-tip': '끄기', onclick: async () => { fill(await api.labLock(x.id)); if (x.id === 'lead') for (const [id, l] of [...CCMY.links]) if (l.lead) ccmyLinkOff(id, '실험 기능을 껐습니다'); ccmyReset(); } }))));
      const code = el('input', { placeholder: '실험 기능 코드를 넣고 Enter', autocomplete: 'off', onkeydown: async (e) => { if (e.key !== 'Enter' || e.isComposing || !code.value.trim()) return; const r = await api.labUnlock(code.value); msg.textContent = r.ok ? '켰습니다. CCMy와의 대화가 새로 시작됩니다.' : '맞는 코드가 아닙니다.'; if (r.ok) { code.value = ''; ccmyReset(); } fill(r.list); } });
      api.labList().then(fill);
      const send = LAB_ON.has('team') || LAB_ON.has('browser') ? [el('div', { class: 'look-label', text: 'ccm-send' }),
        el('label', { class: 'look-check' }, el('input', { type: 'checkbox', checked: LOOK.sendAutoStop === 'off' ? null : '', onchange: (e) => { LOOK.sendAutoStop = e.target.checked ? 'on' : 'off'; applyLook(); api.ccmsendAutoStop(e.target.checked).catch(() => {}); } }), ' 막혀서 다른 모델로 넘어간 세션은 자동으로 멈춤'),
        el('p', { class: 'hint', text: 'ccm-send new 로 만든 세션의 답이 안전장치에 막혀 Claude Code 가 다른 모델로 바꿔 계속하면, CCM 이 그 자리에서 멈추고 만든 세션과 이 Mac 에 알립니다. 이어 갈지는 만든 세션이나 사용자가 정합니다. 끄면 알림만 합니다.' }),
        el('label', { class: 'look-check', 'data-tip': '끄면 항상 기본 모델로 시작합니다. 사용자가 말한 모델은 켜고 끄는 것과 상관없이 그대로 씁니다. Fable 은 편성표에서 추천만 합니다' }, el('input', { type: 'checkbox', checked: LOOK.sendPickModels === 'off' ? null : '', onchange: (e) => { LOOK.sendPickModels = e.target.checked ? 'on' : 'off'; applyLook(); api.ccmsendPickModels(e.target.checked).catch(() => {}); } }), ' 하위 세션의 모델을 맡기는 세션이 일에 맞춰 고름 (끄면 항상 기본 모델)'),
        el('label', { class: 'look-field' }, '회신 뒤 지시가 없으면 정리', el('select', { style: 'width:auto', onchange: (e) => { LOOK.sendArchiveHours = +e.target.value; applyLook(); api.ccmsendArchiveHours(+e.target.value).catch(() => {}); } },
          ...[[0, '끔'], [6, '6시간'], [12, '12시간'], [24, '24시간 (기본)'], [72, '72시간']].map(([v, t]) => el('option', { value: v, text: t, selected: (LOOK.sendArchiveHours ?? 24) === v ? '' : null })))),
        el('p', { class: 'hint', text: 'ccm-send new 로 만든 세션이 만든 세션에 (회신) 을 보낸 뒤 이 시간 동안 지시도 활동도 없으면 끝내고 보관합니다 (세션 목록 › 보관함). 일하는 중 · 답 기다림 · 지금 화면에 띄운 세션은 건너뜁니다. 대화 기록은 남고, 다시 보내면 꺼내서 켭니다.' })] : [];
      return el('div', {}, list, el('div', { class: 'ccmy-note-add' }, code), msg,
        el('p', { class: 'hint', text: '아직 검증 중인 기능은 코드를 넣어야 켜집니다. 켜지 않은 기능은 CCMy가 쓰지도, 언급하지도 않습니다. 이 PC에만 적용됩니다.' }), ...send); }],
    ['plugins', '플러그인', pluginsPage],
    ['keys', '단축키', keysPage],
    ['info', '정보 · 업데이트', () => { const st = el('span', { class: 'hint' });
      if (UPD?.newer) renderCheckResult(st, UPD);
      return el('div', {},
        el('div', { class: 'look-row' }, el('span', { class: 'look-label', text: `Claude Code Manager v${api.appVersion}` }), el('button', { text: '업데이트 확인', onclick: () => checkUpdateInline(st) }), st),
        el('p', { class: 'hint', text: '새 버전이 있으면 위쪽에 「업데이트」 버튼도 나타납니다. macOS 는 누르면 내려받아 설치하고 다시 엽니다.' }),
        el('div', { class: 'look-label', text: '세션 목록' }),
        el('div', { class: 'look-row' }, el('button', { text: '새로고침', onclick: refreshAll }), api.dev ? el('button', { text: '↻ 화면 다시 불러오기 (DEV)', 'data-tip': '고친 화면 코드를 다시 읽습니다 (⌘R) · 메인 쪽 수정은 npm start 를 다시', onclick: () => location.reload() }) : null),
        el('p', { class: 'hint', text: '세션 목록과 메모리를 다시 읽습니다. 보통은 저절로 바뀌므로 목록이 어긋나 보일 때만 누르면 됩니다.' })); }],
  ];
  const NAV_ICON = { // 24×24 stroke icons for the side menu, by page id
    app: '<path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.2 0 1.8-.7 1.8-1.5 0-.9-.8-1.3-.8-2.2 0-.9.8-1.6 1.8-1.6h1.6a4 4 0 0 0 4.1-4C20.5 7 16.7 3.5 12 3.5z"/><path d="M8 11h.01M11.5 7.5h.01M15.5 9h.01"/>',
    surface: '<rect x="4" y="8.5" width="12" height="11" rx="2.5"/><path d="M8 8.500V7a2.5 2.5 0 0 1 2.5-2.500h7A2.5 2.5 0 0 1 20 7v6a2.5 2.5 0 0 1-2.5 2.500H16"/>',
    term: '<path d="M4.5 18L9 6l4.5 12M6 14h6M15.5 18v-5.500M15.5 14.500a2.5 2.5 0 0 1 5 0V18"/>',
    notify: '<path d="M6.5 16.5v-5a5.5 5.5 0 0 1 11 0v5l1.5 2h-14z"/><path d="M10 20.5h4"/>',
    ccmyAuto: '<path d="M5 12a7 7 0 0 1 12-4.9L19 9M19 4.500V9h-4.500M19 12a7 7 0 0 1-12 4.900L5 15M5 19.500V15h4.5"/>',
    ccmyMem: '<path d="M6 4.500h9.500L19 8v11.500H6z"/><path d="M9 10h6M9 13.500h6M9 17h3.5"/>',
    ccmy: '<rect x="5" y="8" width="14" height="11" rx="4"/><path d="M12 8V4.500M9.5 13.500h.01M14.5 13.500h.01"/>',
    accounts: '<circle cx="8" cy="12" r="3.5"/><path d="M11.5 12H20.5M17.5 12v3M20.5 12v2.5"/>',
    machines: '<rect x="3.5" y="4.5" width="11" height="8" rx="1.5"/><path d="M7 16h4M9 12.500V16"/><rect x="15" y="9.5" width="5.5" height="10" rx="1.5"/><path d="M17.5 17h.01"/>',
    lab: '<path d="M9.5 3.5h5M10.5 3.5v6L5 18.5a1.5 1.5 0 0 0 1.3 2h11.4a1.5 1.5 0 0 0 1.3-2L13.5 9.5v-6"/><path d="M7.5 14.5h9"/>',
    plugins: '<path d="M9 4.5h6v3a1.5 1.5 0 0 0 3 0h1.5v5h-2a1.5 1.5 0 0 0 0 3h2v4h-14v-4h2a1.5 1.5 0 0 0 0-3h-2v-5H9z"/>',
    keys: '<rect x="3" y="6.5" width="18" height="11" rx="2.5"/><path d="M7 10.5h.01M11 10.5h.01M15 10.5h.01M8 14h8"/>',
    info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.8h.01"/>',
    termTheme: '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="M7.5 10l3 2.5-3 2.500M13 15h3.5"/>',
  };
  const main = el('div', { class: 'look-main' }), footSt = el('span', { class: 'hint' });
  const GROUP = { app: '화면', notify: '알림 · CCMy', machines: '연결', lab: '연결', plugins: '앱', keys: '앱' }; // side-menu headings, keyed by the first page under each
  let group = '';
  const side = el('div', { class: 'look-side' }, ...PAGES.flatMap(([id, name]) => {
    const head = GROUP[id] && GROUP[id] !== group ? el('div', { class: 'look-group', text: (group = GROUP[id]) }) : null;
    const badge = id === 'machines' ? el('span', { class: 'look-badge lab', text: '실험' }) : id === 'info' && UPD?.newer ? el('span', { class: 'look-badge upd', text: '새 버전' }) : null;
    const b = el('button', { class: 'look-nav', 'data-page': id, onclick: () => show(id) }, el('span', { text: name }), badge);
    b.insertAdjacentHTML('afterbegin', `<svg viewBox="0 0 24 24">${NAV_ICON[id] || NAV_ICON.ccmy}</svg>`); return [head, b]; }));
  const show = (id) => { lookPage = id; const [, name, build] = PAGES.find((p) => p[0] === id) || PAGES[0]; side.querySelectorAll('.look-nav').forEach((b) => b.classList.toggle('active', b.dataset.page === id)); main.replaceChildren(el('h4', { text: name }), build()); main.scrollTop = 0; };
  const dlg = el('dialog', { id: 'term-look', class: 'look-dlg glass', onclose: () => dlg.remove(), onclick: (e) => { if (e.target === dlg) dlg.close(); } }, // a click on the backdrop closes
    el('div', { class: 'look-head' }, el('b', { text: '설정' }), el('button', { class: 'x', text: '×', onclick: () => dlg.close() })),
    el('div', { class: 'look-body' }, side, main),
    el('div', { class: 'look-foot' }, `Claude Code Manager v${api.appVersion} · 바뀐 설정은 바로 적용되고 저장됩니다`, footSt, el('button', { text: '업데이트 확인', onclick: () => checkUpdateInline(footSt) })));
  document.body.append(dlg);
  dlg.showModal();
  show(page || (PAGES.some((p) => p[0] === lookPage) ? lookPage : 'app'));
}
$('#btn-gear').onclick = () => openLook(); // also ⌘, (main.js SHORTCUTS 'settings') and the palette
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#term-look') && !$('#dlg-confirm').open && !e.target.closest?.('[data-own-esc]')) closeLook(); }, true); // a field marked data-own-esc cancels itself instead
