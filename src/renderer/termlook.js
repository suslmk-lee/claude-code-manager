'use strict';
/* global el, $, S, askConfirm, setHead, setRow, setPick, setMore */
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

const FIRST_RUN = (() => { try { return !localStorage.getItem('termLook'); } catch { return false; } })(); // read before applyLook saves one (onboard.js)
const LOOK = (() => { try { return { app: 'default', theme: 'default', surface: 'glass', font: '', size: 13, alpha: 1, termClicks: 'off', ...JSON.parse(localStorage.getItem('termLook') || '{}') }; } catch { return { app: 'default', theme: 'default', surface: 'glass', font: '', size: 13, alpha: 1, termClicks: 'off' }; } })();
// once (0.2.13): 빛 물방울, the face CCMy had, gives way to its new one 씨미; picked again in 설정 it stays
try { if (!localStorage.getItem('seemi')) { localStorage.setItem('seemi', '1'); if (LOOK.ccmyChar === 'glowdrop') { LOOK.ccmyChar = 'seemi'; localStorage.setItem('termLook', JSON.stringify(LOOK)); } } } catch { /* not kept */ }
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
const isLight = (hex) => { const n = parseInt(hex.slice(1), 16); return ((n >> 16) * 299 + (n >> 8 & 255) * 587 + (n & 255) * 114) / 1000 > 140; };
function xtermOptions() { return { minimumContrastRatio: isLight(termBase(currentTheme()).bg) ? 4.5 : 1, // Claude's own pale colours are made for a dark page
    theme: xtermTheme(currentTheme()), fontFamily: fontFamily(), fontSize: Number(LOOK.size) || 13, allowTransparency: true }; }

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
    t.term.options.theme = o.theme; t.term.options.minimumContrastRatio = o.minimumContrastRatio; t.term.options.fontFamily = o.fontFamily; t.term.options.fontSize = o.fontSize;
    if (t.box.isConnected) t.fit.fit();
    t.syncSelection?.(); // the click-forwarding toggle decides who owns a drag
  }
  saveLook();
  document.querySelectorAll('.st-card[data-look]').forEach((r) => r.setAttribute('aria-pressed', String(r.dataset.id === (LOOK[r.dataset.look] || 'glass'))));
}
applyLook(); // the pane background follows the theme from the first paint

function swatch(t) { // mini preview like a theme gallery: two text bars, then green / fg / yellow blocks
  const c = (i, fb) => (t.ansi ? t.ansi[i] : fb), base = termBase(t);
  return el('span', { class: 'swatch', style: `background:${base.bg};border-color:${t.ansi ? c(8, '#444') : appTheme().line}` },
    el('i', { style: `background:${base.fg};width:70%` }), el('i', { style: `background:${c(8, appTheme().dim)};width:55%` }),
    el('b', {}, el('i', { style: `background:${c(2, appTheme().ok)};width:28%` }), el('i', { style: `background:${base.fg};width:34%` }), el('i', { style: `background:${c(3, appTheme().warn)};width:8%` })));
}
function uiSwatch(a) { // mini app window: header strip with the accent dot, body with text lines and an accent pill
  return el('span', { class: 'ui-swatch', style: `background:${a.page || a.bg};border-color:${a.line}` },
    el('span', { class: 'top', style: `background:${a.panel};border-bottom:1px solid ${a.line}` }, el('i', { style: `background:${a.acc}` }), el('i', { style: `background:${a.dim}` }), el('i', { style: `background:${a.dim}` })),
    el('span', { class: 'body' }, el('i', { style: `background:${a.fg};width:72%` }), el('i', { style: `background:${a.dim};width:50%` }), el('i', { style: `background:${a.acc};width:30%;height:5px` })));
}
// 설정 › 연결 › 원격 PC (실험 기능 'remote', src/machines.js) :: A. 이 PC 를 원격 PC 로 쓸 준비  B. 다른 PC 등록
const MACHINE_ST = { online: '연결됨', connecting: '연결 중', offline: '끊김', auth: '키 인증 실패', node: 'Node 없음', error: '오류', off: '꺼짐' };
// a ••• button with its few actions: [[text, fn, danger]]. A popover: 설정 is a modal dialog, where the app's right-click menu (#ctx) cannot be clicked
function moreMenu(name, items, disabled) {
  const pop = el('div', { class: 'plug-menu', popover: 'auto', 'data-own-esc': '' },
    ...items.map(([text, fn, danger]) => el('button', { class: danger ? 'danger' : null, text, onclick: () => { pop.hidePopover(); fn(); } })));
  const b = el('button', { class: 'plug-more', text: '•••', 'aria-label': `${name} 메뉴`, 'data-own-esc': '', disabled: disabled ? '' : null, onclick: () => {
    pop.showPopover(); const r = b.getBoundingClientRect(), h = pop.offsetHeight;
    pop.style.left = `${r.right - pop.offsetWidth}px`; pop.style.top = `${r.bottom + 4 + h > innerHeight ? r.top - h - 4 : r.bottom + 4}px`; pop.firstChild.focus();
  } });
  return el('span', {}, b, pop);
}
// 설정 › 연결 › 브라우저 로그인 계정 (src/vault.js, 실험 기능 'browser') :: 왼쪽에서 사이트, 오른쪽에 그 사이트의 계정. 비밀번호는 가리고, 「보기」는 Touch ID 뒤에 10초만.
// 이름 · 역할에 비밀번호가 든 계정 (a.leak) 은 여기서도 점으로만 보이고, 「이름 바꾸기」 탭에서 한꺼번에 고친다
function accountsPage() {
  const POL = { auto: '자동 입력', ask: '매번 묻기' }, DOTS = '••••••';
  const LAST = { ok: ['ok', '로그인 칸 넘어감'], rejected: ['bad', '거절된 듯 (로그인 칸 그대로)'], failed: ['bad', '넣지 못함'], declined: ['wait', '사용자가 거절'] };
  const errText = (e) => String(e?.message || e).replace(/^.*?Error: /, ''), bare = (o) => o.replace(/^https:\/\//, '');
  const when = (t) => new Date(t).toLocaleString(), who = (l) => (l.session === '사용자' ? '사용자' : `세션 ${String(l.session).slice(0, 8)}`);
  const day = (t) => { const d = new Date(t); return d.toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) }); };
  const shown = (a, k) => (a.leak.includes(k) ? DOTS : a[k]);
  let all = [], log = [], tab = 'list', site = null, edit = null, adding = null, csv = null; // csv: the file open in 가져오기
  // edit: the account open in 고치기 · adding: what 추가 starts from
  const tabs = el('div', { class: 'st-seg', role: 'tablist' }), body = el('div', {}), msg = el('p', { class: 'plug-msg bad', role: 'status', hidden: '' });
  const say = (e) => { msg.textContent = e ? errText(e) : ''; msg.hidden = !e; };
  const find = el('input', { type: 'search', placeholder: '사이트 · 이름 · ID 찾기', 'aria-label': '계정 찾기', autocomplete: 'off', spellcheck: 'false', oninput: () => { if (tab !== 'list' && tab !== 'csv') tab = 'list'; edit = adding = null; draw(); } });
  const input = (v, ph, max) => el('input', { value: v || '', placeholder: ph, maxlength: max || null, autocomplete: 'off', spellcheck: 'false' });
  const secret = (ph) => el('input', { type: 'password', placeholder: ph, autocomplete: 'new-password' });
  const field = (nm, i) => el('label', { class: 'br-field' }, el('span', { class: 'nm', text: nm }), i);
  const policy = (now, extra) => el('select', {}, ...[...(extra ? [['', extra]] : []), ...Object.entries(POL)].map(([k, v]) => el('option', { value: k, text: v, selected: k === now ? '' : null })));
  const acts = (save, close, name) => { const err = el('span', { class: 'err', role: 'alert' });
    return el('div', { class: 'acts' }, err, close ? el('button', { type: 'button', text: '닫기', onclick: close }) : null, el('button', { type: 'button', class: 'primary', text: name, onclick: async () => { try { await save(); } catch (e) { err.textContent = errText(e); } } })); };
  // 고치기 :: everything but the site. The name and role are what sessions see; the note only the user
  const editor = (a) => {
    const v = (k) => (a.leak.includes(k) ? '' : a[k]);
    const e = { label: input(v('label'), '예: 조직 관리자', '40'), role: input(v('role'), '예: 조직 보안 관리자', '40'), note: input(a.note, '만료일 · 용도 (세션에는 안 보임)', '200'), pw: secret('바꿀 때만'), policy: policy(a.policy),
      sites: input(a.sites.map(bare).join(' '), '띄어 써서 여럿'), showId: el('input', { type: 'checkbox', checked: a.showId ? '' : null }) };
    const save = async () => {
      if (a.leak.includes('label') && !e.label.value.trim()) throw new Error('새 이름을 적어 주세요');
      await api.vaultSave({ id: a.id, label: e.label.value, role: e.role.value, note: e.note.value, policy: e.policy.value, sites: e.sites.value, showId: e.showId.checked, pw: e.pw.value || undefined }); edit = null; await fill();
    };
    const mine = log.filter((l) => (l.id ? l.id === a.id : l.origin === a.origin && l.label === a.label)).slice(0, 8);
    return el('div', { class: 'acct-edit' },
      el('div', { class: 'grid' }, field('이름 (세션에 보임)', e.label), field('역할 (세션에 보임)', e.role), field('새 비밀번호', e.pw), field('로그인할 때', e.policy)),
      field('메모', e.note), field('이 계정으로 로그인하는 다른 사이트 (SSO)', e.sites),
      el('label', { class: 'look-check' }, e.showId, ' 이 계정의 ID 를 세션에게 보여 줌'),
      acts(save, () => { edit = null; draw(); }, '저장'),
      el('div', { class: 'acct-log' }, el('span', { class: 'nm', text: '이 계정의 최근 기록' }), ...(mine.length ? mine.map((l) => el('div', { text: `${when(l.t)} · ${who(l)} · ${l.result}` })) : [el('div', { text: '없음' })])));
  };
  const card = (a) => {
    const st = a.last && LAST[a.last.result], name = shown(a, 'label'), pw = el('span', { class: 'acct-pw' });
    const reveal = async () => { try { pw.textContent = await api.vaultReveal(a.id); say(); setTimeout(() => { pw.textContent = ''; }, 10000); } catch (e) { say(e); } };
    const drop = async () => { if (await askConfirm(`${bare(a.origin)} 의 "${name}" 계정 (${a.user}) 을 지울까요?`, { title: '계정 지우기', ok: '지우기' })) { try { await api.vaultRemove(a.id); await fill(); } catch (e) { say(e); } } };
    return el('div', { class: 'acct' },
      el('div', { class: 'acct-top' }, el('i', { class: 'acct-dot ' + (st ? st[0] : ''), 'data-tip': st ? `마지막 로그인 :: ${st[1]} · ${when(a.last.t)}` : '세션이 아직 로그인하지 않음' }),
        el('b', { text: name }), a.role ? el('span', { class: 'chip', text: shown(a, 'role') }) : null, a.leak.length ? el('span', { class: 'chip warn', text: `${a.leak.includes('label') ? '이름' : '역할'}에 비밀번호` }) : null,
        el('span', { class: 'when', text: a.lastUsed ? day(a.lastUsed) : '안 씀', 'data-tip': a.lastUsed ? `마지막으로 넣은 때 :: ${when(a.lastUsed)}` : null })),
      el('div', { class: 'acct-sub' }, el('span', { class: 'id', text: [a.user + (a.showId ? ' (세션에 보임)' : ''), POL[a.policy], st && st[0] === 'bad' && st[1], a.note].filter(Boolean).join(' · ') }), pw,
        el('button', { type: 'button', text: '비밀번호 보기', onclick: reveal }),
        el('button', { type: 'button', text: '고치기', 'aria-expanded': String(edit === a.id), onclick: () => { edit = edit === a.id ? null : a.id; draw(); body.querySelector('.acct-edit input')?.focus(); } }),
        moreMenu(name, [['복제', () => { adding = { url: a.origin, role: a.leak.includes('role') ? '' : a.role, policy: a.policy }; draw(); focusAdd(); }], ['지우기', drop, true]])),
      edit === a.id ? editor(a) : null);
  };
  const focusAdd = () => [...body.querySelectorAll('.acct-add input')].find((i) => !i.value)?.focus();
  const addForm = () => {
    const f = { url: input(adding?.url, 'https://…'), label: input('', '예: 데모', '40'), role: input(adding?.role, '선택, 예: 조직 관리자', '40'), user: input(''), pw: secret(''), policy: policy(adding?.policy, '기본 (관리자는 매번 묻기)') };
    const save = async () => { const a = await api.vaultSave({ url: f.url.value.trim(), label: f.label.value, role: f.role.value, user: f.user.value, pw: f.pw.value, policy: f.policy.value || undefined }); site = a.origin; adding = null; find.value = ''; await fill(); };
    return el('div', { class: 'acct-add' }, el('h3', { text: '계정 추가' }), field('로그인 페이지 주소', f.url),
      el('div', { class: 'grid' }, field('이름 (세션에 보임)', f.label), field('역할 (세션에 보임)', f.role), field('ID', f.user), field('비밀번호', f.pw)), field('로그인할 때', f.policy),
      el('p', { class: 'hint', text: '비밀번호는 이 PC 의 키체인 키로 암호화해 이 PC 에만 둡니다. 2단계 인증 · 캡차는 저장하지 않고 직접 하도록 넘깁니다.' }),
      acts(save, all.length ? () => { adding = null; draw(); } : null, '추가'));
  };
  const listTab = () => {
    if (!all.length) return [el('p', { class: 'hint', text: '저장한 계정이 없습니다. 여기서 추가하거나, 브라우저 칸에서 직접 로그인하면 저장할지 묻습니다.' }), addForm()];
    const q = find.value.trim().toLowerCase(), by = new Map(), hit = (a) => [bare(a.origin), a.user, a.note, ...['label', 'role'].filter((k) => !a.leak.includes(k)).map((k) => a[k])].some((t) => t.toLowerCase().includes(q));
    for (const a of all) if (!q || hit(a)) by.set(a.origin, [...(by.get(a.origin) || []), a]);
    if (!by.size && !adding) return [el('p', { class: 'hint', text: `「${find.value.trim()}」에 맞는 계정이 없습니다.` })];
    if (!by.has(site)) site = by.keys().next().value;
    const mine = by.get(site) || [], sso = [...new Set(mine.flatMap((a) => a.sites))].map(bare);
    return [el('div', { class: 'acct-two' },
      el('nav', { 'aria-label': '사이트' }, ...[...by].map(([o, as]) => el('button', { type: 'button', 'aria-current': o === site && !adding ? 'true' : null, 'data-site': o, onclick: () => { site = o; edit = adding = null; say(); draw(); [...body.querySelectorAll('[data-site]')].find((b) => b.dataset.site === o)?.focus(); } },
        el('span', { class: 'o', text: bare(o) }), as.some((a) => a.leak.length) ? el('i', { class: 'acct-dot wait', 'data-tip': '이름이나 역할에 비밀번호가 들어 있는 계정이 있음' }) : null, el('small', { text: String(as.length) })))),
      el('div', { class: 'acct-pane' }, ...(adding ? [addForm()] : [el('h3', { text: bare(site) }), sso.length ? el('p', { class: 'hint', text: `이 로그인을 쓰는 사이트: ${sso.join(' · ')}` }) : null, ...mine.map(card)].filter(Boolean))))];
  };
  const renameTab = () => {
    const rows = all.filter((a) => a.leak.length).map((a) => ({ a, in: a.leak.map((k) => [k, input('', k === 'label' ? '새 이름, 예: 관리자' : '새 역할', '40')]), err: el('span', { class: 'err', role: 'alert' }) }));
    const save = async () => {
      let left = false;
      for (const r of rows) {
        const set = r.in.filter(([, i]) => i.value.trim()); r.err.textContent = '';
        if (!set.length || r.done) continue;
        try { await api.vaultSave({ id: r.a.id, ...Object.fromEntries(set.map(([k, i]) => [k, i.value])) }); r.done = true; } catch (e) { left = true; r.err.textContent = errText(e); }
      }
      if (!left) await fill(); // one refused: the rows stay as typed, with why
    };
    return [el('p', { class: 'hint', text: '이름과 역할은 세션에 보이는 글입니다. 비밀번호 대신 어떤 계정인지 알 수 있는 말로 바꿔 주세요. 바꾸기 전에는 세션이 이 계정을 쓸 수 없습니다.' }),
      el('div', { class: 'plug-list' }, ...rows.map((r) => el('div', { class: 'acct-fix' }, el('b', { text: bare(r.a.origin) }), el('span', { class: 'id', text: r.a.user }), el('div', {}, ...r.in.map(([k, i]) => { i.setAttribute('aria-label', `${bare(r.a.origin)} ${r.a.user} ${k === 'label' ? '새 이름' : '새 역할'}`); return i; }), r.err)))),
      el('div', { class: 'acct-acts' }, el('button', { type: 'button', class: 'primary', text: '적은 것 저장', onclick: save }))];
  };
  // 가져오기 :: a CSV export read by the app (vault.openCsv): only addresses and IDs come here. Nothing is ticked to begin with
  const bring = async () => { try { const r = await api.vaultCsv(); if (!r) return; csv = { ...r, on: new Set() }; tab = 'csv'; edit = adding = null; find.value = ''; say(); draw(); } catch (e) { say(e); } };
  const endCsv = async () => {
    const f = csv; csv = null; tab = 'list';
    const del = await askConfirm(`「${f.name}」에는 비밀번호가 그대로 적혀 있습니다. 다 가져왔으면 지우는 것이 안전합니다.\n휴지통을 거치지 않고 바로 지웁니다.`, { title: '내보낸 파일을 지울까요?', ok: '파일 지우기' });
    await api.vaultCsvClose(del).catch(say); await fill();
  };
  const csvTab = () => {
    const ST = { new: '', update: '저장한 것과 비밀번호가 다름', same: '이미 있음' }, q = find.value.trim().toLowerCase(), err = el('span', { class: 'err', role: 'alert' });
    const rows = csv.rows.filter((r) => !q || [r.origin, r.user, r.title].some((x) => x.toLowerCase().includes(q))), can = rows.filter((r) => r.state !== 'same');
    const go = el('button', { type: 'button', class: 'primary', onclick: async () => {
      try { const r = await api.vaultCsvTake([...csv.on]); if (r.failed.length) { err.textContent = `${r.done}개 가져옴 · 못 가져온 것: ${r.failed.join(' / ')}`; csv.on.clear(); return count(); } await endCsv(); } catch (e) { err.textContent = errText(e); } } });
    const all1 = el('input', { type: 'checkbox', onchange: () => { for (const r of can) csv.on[all1.checked ? 'add' : 'delete'](r.i); for (const i of list.querySelectorAll('input:not(:disabled)')) i.checked = all1.checked; count(); } });
    const count = () => { go.textContent = `고른 ${csv.on.size}개 가져오기`; go.disabled = !csv.on.size; all1.checked = can.length > 0 && can.every((r) => csv.on.has(r.i)); };
    const list = el('div', { class: 'plug-list acct-csv' }, ...rows.map((r) => el('label', {}, el('input', { type: 'checkbox', disabled: r.state === 'same' ? '' : null, checked: csv.on.has(r.i) ? '' : null, onchange: (e) => { csv.on[e.target.checked ? 'add' : 'delete'](r.i); count(); } }),
      el('b', { text: bare(r.origin) }), el('span', { class: 'id', text: r.user }), el('small', { text: ST[r.state] }))));
    count();
    return [el('p', { class: 'hint', text: `세션이 로그인에 써도 되는 계정만 고르세요. 가져온 계정은 세션이 쓸 때마다 묻고, 이름은 「계정 1」처럼 붙습니다 (고치기에서 바꿀 수 있음).${csv.skipped ? ` 주소가 https 가 아니거나 빈 칸이 있거나 겹치는 ${csv.skipped}줄은 뺐습니다.` : ''}` }),
      el('label', { class: 'look-check' }, all1, q ? ' 찾은 것 모두' : ' 모두'), list, el('div', { class: 'acct-acts' }, err, el('button', { type: 'button', text: '닫기', onclick: endCsv }), go)];
  };
  const logTab = () => {
    return [log.length ? el('div', { class: 'ccmy-notes' }, ...log.slice(0, 30).map((l) => el('div', { class: 'ccmy-note' }, el('span', { class: 'ccmy-tag wait', text: l.result.split(':')[0] }),
      el('span', { text: `${when(l.t)} · ${bare(l.origin)} · ${l.label} · ${who(l)}`, 'data-tip': l.result })))) : el('p', { class: 'hint', text: '기록이 없습니다.' })];
  };
  const draw = () => {
    const bad = all.filter((a) => a.leak.length).length;
    if (tab === 'fix' && !bad) tab = 'list';
    tabs.replaceChildren(...[['list', `계정 ${all.length}`], ...(bad ? [['fix', `이름 바꾸기 ${bad}`]] : []), ['log', '기록'], ...(csv ? [['csv', `가져오기 ${csv.rows.length}`]] : [])].map(([k, t]) => el('button', { type: 'button', role: 'tab', 'aria-selected': String(k === tab), text: t, onclick: () => { tab = k; edit = adding = null; say(); draw(); tabs.querySelector('[aria-selected="true"]').focus(); } })));
    const top = body.querySelector('nav')?.scrollTop || 0;
    body.replaceChildren(...{ list: listTab, fix: renameTab, log: logTab, csv: csvTab }[tab]());
    const nav = body.querySelector('nav'); if (nav) nav.scrollTop = top;
  };
  const fill = async () => {
    try { [all, log] = await Promise.all([api.vaultList(), api.vaultLog()]); } catch (e) { return say(e); }
    all.sort((x, y) => x.origin.localeCompare(y.origin, undefined, { numeric: true }) || x.label.localeCompare(y.label)); draw();
  };
  const [q, more] = setMore('세션의 Claude 가 브라우저 칸에서 로그인할 때 쓰는 계정입니다 (ccm-browser login). Claude 에게는 이름 · 역할 · 마지막 결과만 보이고 (ID 는 허락한 계정만) ID/비밀번호는 CCM 이 직접 넣습니다. 저장한 주소와 정확히 같은 사이트(https)에서만 넣습니다. 「매번 묻기」 계정은 넣기 전에 창으로 묻고, 세션은 그 창에 답할 수 없습니다.');
  fill();
  return el('div', { class: 'plug' },
    el('div', { class: 'plug-top acct-bar' }, tabs, find, q, el('button', { type: 'button', text: '가져오기', 'data-tip': 'Chrome · Edge · 1Password 등에서 내보낸 CSV 파일', onclick: bring }), el('button', { type: 'button', class: 'primary', text: '+ 추가', onclick: () => { tab = 'list'; edit = null; adding = {}; say(); draw(); focusAdd(); } })), more, msg, body,
    setRow('Claude 가 조작할 때 브라우저 칸', '필요할 때만 :: 화면을 가리지 않고 뒤에서 조작합니다.', setPick([['', '필요할 때만 열기'], ['always', '항상 열기']], LOOK.browserOpen === 'always' ? 'always' : '', (v) => { LOOK.browserOpen = v; applyLook(); }),
      '필요할 때만(기본) :: 주소 줄의 「브라우저」 버튼에 하는 일을 보여 주고, 시안 보여 주기 · 로그인 도움 · Claude 가 보여 달라고 할 때만 칸이 열립니다. 항상 :: 조작할 때마다 칸을 엽니다.'));
}
// 설정 › 플러그인 (src/plugins.js) :: 설치됨 (업데이트가 위) · 둘러보기 (찾기 + 분류) · 마켓플레이스. 줄을 누르면 그 자리에서 자세히, ••• 은 끄기 · 삭제
let pluginProfile = 'default', pluginTab = 'installed';
const PLUGIN_CATS = { development: '개발', productivity: '생산성', database: '데이터베이스', monitoring: '모니터링', security: '보안', design: '디자인', deployment: '배포', testing: '테스트' };
function pluginsPage() {
  const errText = (e) => String(e?.message || e).replace(/^.*?Error: /, '');
  const tabs = el('div', { class: 'st-seg', role: 'tablist' }), body = el('div', {}), list = el('div', {}), chips = el('div', { class: 'plug-chips' });
  const state = el('span', { class: 'hint' }), msg = el('p', { class: 'plug-msg', role: 'status', hidden: '' }), open = new Set(); // open: ids of the rows showing their details
  let busy = null, last = null, cat = '', limit = 100, asked = 0; // busy: { id, text } while a claude plugin command runs
  const all = () => (last?.markets || []).flatMap((m) => m.plugins.map((p) => ({ ...p, market: m.name })));
  const catOf = (p) => PLUGIN_CATS[p.category] || '기타';
  const say = (t, bad) => { msg.textContent = t; msg.hidden = !t; msg.classList.toggle('bad', !!bad); };
  const menu = (p) => moreMenu(p.name, [[p.enabled ? '끄기' : '켜기', () => run(p, p.enabled ? 'disable' : 'enable')],
    ['삭제', async () => { if (await askConfirm(`"${p.name}" 플러그인을 삭제할까요?\n새로 시작하는 세션부터 쓸 수 없습니다. 다시 설치할 수 있습니다.`, { title: '플러그인 삭제', ok: '삭제' })) run(p, 'uninstall'); }, true]], busy);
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
  const group = (title, ps) => (ps.length ? [title ? setHead(title) : null, el('div', { class: 'plug-list' }, ...ps.map((p) => row(p)))] : []).filter(Boolean);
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
      setHead('마켓플레이스 추가', '비공개 저장소는 이 PC 의 git 자격 증명 · ssh 키로 받습니다. 인증을 묻는 창은 띄우지 않으니, 실패하면 터미널에서 git clone 이 되는지 먼저 확인하세요.'), el('div', { class: 'ccmy-note-add' }, add, el('button', { text: '추가', disabled: busy ? '' : null, onclick: addMarket }))]; },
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
  return el('div', { class: 'plug' }, el('div', { class: 'plug-top' }, tabs, state, el('button', { class: 'plug-check', text: '다시 확인', onclick: () => { if (!busy) load(true); } }), pick), msg, body);
}
function machinesPage() {
  const copyBtn = (t) => el('button', { text: '복사', onclick: () => navigator.clipboard.writeText(t).catch(() => {}) });
  const row = (state, label, ...rest) => el('div', { class: 'ccmy-note' }, el('span', { class: 'ccmy-tag' + (state === true ? '' : state === false ? ' off' : ' wait'), text: state === true ? '됨' : state === false ? '안 됨' : state }), typeof label === 'string' ? el('span', { text: label }) : label, ...rest);
  const errText = (e) => String(e?.message || e).replace(/^.*?Error: /, '');
  // A. this PC as a remote PC
  const self = el('div', { class: 'ccmy-notes', hidden: '' }), addr = el('div', { class: 'ccmy-notes' }), ready = el('div', {}, setRow('확인하는 중…', '', null)), keyMsg = el('span', { class: 'hint' });
  const keyIn = el('input', { class: 'wide', placeholder: 'ssh-ed25519 AAAA… 를 붙여 넣고 Enter', autocomplete: 'off', onkeydown: async (e) => {
    if (e.key !== 'Enter' || e.isComposing || !keyIn.value.trim()) return;
    try { const r = await api.machineAuthorize(keyIn.value); keyMsg.textContent = r.added ? '추가했습니다. 그 PC 에서 이 PC 를 등록하세요.' : '이미 들어 있는 키입니다.'; keyIn.value = ''; } catch (err) { keyMsg.textContent = errText(err); }
  } });
  const selfP = api.machineSelf();
  selfP.then((r) => {
    const miss = [!r.ssh && '원격 로그인', !r.node && 'Node', !r.claude && 'Claude Code'].filter(Boolean); // all there: one line, the list behind 자세히
    self.hidden = !miss.length;
    ready.replaceChildren(setRow(miss.length ? '아직 준비되지 않음' : '준비됨', miss.length ? `${miss.join(' · ')} 이(가) 없습니다.` : '원격 로그인 · Node · Claude Code 모두 됨', el('button', { text: '자세히', onclick: () => { self.hidden = !self.hidden; } })));
    self.replaceChildren(...[ // replaceChildren would print a null as text
    row(r.ssh, '원격 로그인 (SSH)', r.ssh ? null : el('button', { text: r.platform === 'darwin' ? '설정 열기' : '안내', onclick: () => (r.platform === 'darwin' ? api.machineOpenSharing() : alert('sshd (OpenSSH 서버) 를 켜 주세요')) })),
    row(!!r.node, r.node ? `Node · ${r.node}` : 'Node (brew install node 등으로 설치)'),
    row(!!r.claude, r.claude ? `Claude Code · ${r.claude}` : 'Claude Code'),
    r.daemon.needed ? row(r.daemon.installed && r.daemon.loaded ? true : '처음에', '데몬 서비스 (로그인 세션에서 Claude 데몬 · 키체인)', r.daemon.installed ? null : el('span', { class: 'hint', text: '원격에서 처음 세션을 켤 때 설치' })) : null].filter(Boolean));
    addr.replaceChildren(...[
    el('div', { class: 'ccmy-note' }, el('span', { class: 'ccmy-tag wait', text: '주소' }), el('span', { text: `${r.user}@${r.host}` }), copyBtn(`${r.user}@${r.host}`)),
    r.tailscale ? el('div', { class: 'ccmy-note' }, el('span', { class: 'ccmy-tag wait', text: 'Tailscale' }), el('span', { text: `${r.user}@${r.tailscale}` }), copyBtn(`${r.user}@${r.tailscale}`)) : null].filter(Boolean));
  }).catch((e) => ready.replaceChildren(el('p', { class: 'hint', text: errText(e) })));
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
    setHead('등록한 PC', '세션은 그 PC 에서 돌고, 이 앱을 닫아도 계속됩니다. 그 PC 의 세션은 이름 앞에 @이름 이 붙어 목록에 함께 나옵니다. 터미널 · 대화 · 폰 원격은 그대로 쓸 수 있고, 폴더 트리 · 통계 · 메모리는 이 PC 의 것만 보입니다.'), list,
    setHead('다른 PC 추가', '1) 아래 「내 공개키」를 복사해 그 PC 의 설정 › 연결 › 원격 PC 「들어올 PC 의 공개키」에 추가합니다.  2) 이름과 그 PC 에 보이는 주소로 등록합니다. 같은 Wi-Fi 면 .local 주소, 다른 네트워크면 Tailscale 주소를 씁니다 (한 번 연결되면 그 PC 의 Tailscale 주소를 알아 두고, .local 이 안 될 때 그쪽으로 연결합니다).'),
    mine, el('div', { class: 'ccmy-note-add' }, nameIn, targetIn, find, el('button', { class: 'primary', text: '등록', onclick: add })), found, addMsg,
    setHead('이 PC 를 다른 PC 에서 쓰기', '다른 PC 의 CCM 이 이 PC 에 ssh 로 들어와 이 PC 의 세션을 보고 켭니다. 준비가 되어 있고 들어올 PC 의 공개키를 추가하면 됩니다. 이 PC 에 로그인되어 있어야 합니다 (화면 잠금은 괜찮음).'),
    ready, self, addr, setRow('들어올 PC 의 공개키', '그 PC 의 설정 › 연결 › 원격 PC 에서 「내 공개키」를 복사해 붙여 넣으세요.', keyIn), keyMsg);
}
