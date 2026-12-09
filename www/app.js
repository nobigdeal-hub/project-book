/* Project Book — 독서 기록 앱
 * 모든 기록은 이 기기(localStorage)에만 저장됩니다.
 */
'use strict';

// ---------------------------------------------------------------- storage
const STORE_KEY = 'projectbook.v1';
const BG_PRESETS = [
  { id: 'plain', name: '무지' }, { id: 'fog', name: '안개' }, { id: 'ink', name: '먹' }, { id: 'rain', name: '비' },
  { id: 'pencil', name: '연필' }, { id: 'cloud', name: '구름' }, { id: 'ash', name: '재' },
];
const SCREENS = [
  { id: 'home', name: '홈' }, { id: 'book', name: '책 상세' },
  { id: 'memo', name: '생각 쓰기' }, { id: 'review', name: '읽은 후에 남긴 생각' }, { id: 'form', name: '책 등록' },
];
const DEFAULT_BG = { home: 'fog', book: 'ink', memo: 'rain', review: 'cloud', form: 'pencil' };
// 예전 시안의 배경 이름 → 지금 이름
const OLD_BG = { paper: 'plain', spring: 'fog', forest: 'ink', sea: 'rain', sunset: 'pencil', lavender: 'cloud', autumn: 'ash' };

function normalizeBackgrounds(s) {
  s.customBgs = s.customBgs || {};
  const bgs = Object.assign({}, DEFAULT_BG, s.backgrounds);
  for (const k in bgs) {
    const v = OLD_BG[bgs[k]] || bgs[k];
    const known = BG_PRESETS.some((p) => p.id === v) || s.customBgs[v];
    bgs[k] = known ? v : DEFAULT_BG[k];
  }
  s.backgrounds = bgs;
  return s;
}
const COVER_TINTS = ['#e9c4c0', '#c9dbc4', '#c3d4e4', '#ecd2b0', '#d8cbe6', '#e4d7b8', '#bfd9d6'];
// 사진이 없을 때 고르는 표지 색과 모양
const COVER_COLORS = [...COVER_TINTS, '#dcd9d4', '#a8a7a4', '#6e6f73', '#4b5a6c', '#7d5450'];
const COVER_STYLES = [['plain', '기본'], ['band', '띠지'], ['frame', '테두리'], ['label', '라벨'], ['stripe', '줄무늬'], ['cloth', '양장']];

let state; // 시작할 때 load()로 채움

function load() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      return normalizeBackgrounds(JSON.parse(raw));
    }
  } catch (e) { console.error(e); }
  return sampleData();
}
function save() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
  } catch (e) {
    console.error(e);
    toast('저장하지 못했어요. 큰 사진을 줄여 보세요.');
    return;
  }
  if (typeof trackChanges === 'function') trackChanges();
  if (typeof scheduleShare === 'function') scheduleShare();
}
function hasSaved() {
  try { return !!localStorage.getItem(STORE_KEY); } catch (e) { return false; }
}

// ---------------------------------------------------------------- helpers
const $ = (sel, root = document) => root.querySelector(sel);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function daysAgo(n) {
  const d = new Date(); d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function daysBetween(a, b = today()) {
  if (!a) return 0;
  return Math.round((new Date(b + 'T00:00') - new Date(a + 'T00:00')) / 86400000);
}
function fmtDate(s) {
  if (!s) return '—';
  const [y, m, d] = s.split('-');
  return `${y}. ${+m}. ${+d}.`;
}
function fmtShort(s) {
  if (!s) return '—';
  const [y, m, d] = s.split('-');
  return `${y.slice(2)}.${m}.${d}`;
}
function relDays(s) {
  const n = daysBetween(s);
  if (n <= 0) return '오늘';
  if (n === 1) return '어제';
  if (n < 30) return `${n}일 전`;
  if (n < 365) return `${Math.floor(n / 30)}달 전`;
  return `${Math.floor(n / 365)}년 전`;
}
// 책의 시작한 날·다 읽은 날은 정확하지 않아도 된다:
// '2026-06-03'(정확한 날) · '2026-06'(몇 월쯤) · '2026'(몇 년쯤) · '?'(모름) · ''(없음)
function dateKind(s) {
  if (!s) return 'none';
  if (s === '?') return 'unknown';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return 'day';
  if (/^\d{4}-\d{2}$/.test(s)) return 'month';
  if (/^\d{4}$/.test(s)) return 'year';
  return 'none';
}
function yearText(y) { return +y === new Date().getFullYear() ? '올해' : `${y}년`; }
function fmtBookDate(s, short = false) {
  const [y, m] = (s || '').split('-');
  switch (dateKind(s)) {
    case 'day': return short ? fmtShort(s) : fmtDate(s);
    case 'month': return `${short && +y !== new Date().getFullYear() ? y.slice(2) + '년' : yearText(y)} ${+m}월쯤`;
    case 'year': return yearText(y);
    case 'unknown': return '모름';
    default: return '—';
  }
}
// 정렬·비교용 대략의 날짜 (몇 월쯤 → 그달 15일, 몇 년쯤 → 7월 1일, 오늘을 넘지 않게)
function approxDate(s) {
  const k = dateKind(s);
  let v = k === 'day' ? s : k === 'month' ? s + '-15' : k === 'year' ? s + '-07-01' : null;
  if (v && v > today()) v = today();
  return v;
}

function stars(n) { return '★'.repeat(n || 0) + '☆'.repeat(5 - (n || 0)); }

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), 2000);
}

// 확인 창 (휴대폰 기본 창 대신 앱 안에서 띄움)
function ask(message, okLabel = '지우기', cancelLabel = '그만두기') {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'dialog-wrap';
    wrap.innerHTML = `<div class="dialog" role="alertdialog" aria-modal="true">
      <p>${esc(message)}</p>
      <div class="actions"><button class="btn light" data-v="0">${esc(cancelLabel)}</button>
      <button class="btn rose" data-v="1">${esc(okLabel)}</button></div></div>`;
    wrap.onclick = (e) => {
      const v = e.target.closest('button')?.dataset.v;
      if (v === undefined && e.target !== wrap) return;
      wrap.remove(); resolve(v === '1');
    };
    document.body.appendChild(wrap);
  });
}

function bookById(id) { return state.books.find((b) => b.id === id); }
function lastActivity(b) {
  const dates = [approxDate(b.startDate), b.createdAt, ...b.memos.map((m) => m.date)].filter(Boolean).sort();
  return dates[dates.length - 1];
}
function latestMemo(b) {
  return [...b.memos].sort((x, y) => (y.date + y.id).localeCompare(x.date + x.id))[0];
}

// 그림 주소를 CSS 안에 넣어도 안전하게 (사진 data: 주소나 https 주소만)
function safeUrl(u) {
  u = String(u || '');
  if (!/^(data:image\/|https:\/\/)/.test(u)) return '';
  return u.replace(/['"()\\\s<>]/g, (c) => '%' + c.charCodeAt(0).toString(16).padStart(2, '0'));
}

function isDarkColor(hex) {
  const n = parseInt(hex.slice(1), 16);
  const lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum < 0.55;
}
function coverHTML(b, cls = '') {
  if (b.cover) return `<div class="cover ${cls}" style="background-image:url('${safeUrl(b.cover)}')"></div>`;
  const tint = /^#[0-9a-f]{6}$/i.test(b.tint || '') ? b.tint : COVER_TINTS[0];
  const shape = COVER_STYLES.some(([k]) => k === b.coverStyle) ? b.coverStyle : 'plain';
  return `<div class="cover generated cv-${shape} ${isDarkColor(tint) ? 'dark' : ''} ${cls}" style="--tint:${tint}"><span>${esc(b.title)}</span></div>`;
}

const ICONS = {
  gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
  shelf: '<svg viewBox="0 0 24 24"><path d="M3 20h18"/><path d="M5 20V6h3v14"/><path d="M8 20V4h3v16"/><path d="M13.2 7.3l2.9-.8 3.6 13.3-2.9.8z"/></svg>',
};

// ---------------------------------------------------------------- background
// PC처럼 가로로 넓은 화면에서는 가로용 그림(-wide)을 쓴다. 세로 그림을 늘리면 위아래가 잘려서.
const wideQuery = window.matchMedia('(min-aspect-ratio: 5/4)');
function setBackground(screen) {
  setBackground.screen = screen;
  const val = state.backgrounds[screen] || DEFAULT_BG[screen];
  const url = state.customBgs[val] || `bg/${val}${wideQuery.matches ? '-wide' : ''}.jpg`;
  $('#bg').style.backgroundImage = `url('${url}')`;
}
wideQuery.addEventListener?.('change', () => setBackground.screen && setBackground(setBackground.screen));

// ---------------------------------------------------------------- router
const routes = [
  // 화면 주소: #home, #book-<책>, #memo-<책>[-<생각>], #review-<책>, #add, #edit-<책>, #prefs, #shelf
  //          친구가 보여 준 책장: #s-<공유 id>, #s-<공유 id>-<책>
  [/^home$/, viewHome],
  [/^book-(\w+)$/, viewBook],
  [/^memo-(\w+)(?:-(\w+))?$/, viewMemo],
  [/^review-(\w+)$/, viewReview],
  [/^add$/, (m, app) => bookForm(app, null)],
  [/^edit-(\w+)$/, (m, app) => bookForm(app, m[1])],
  [/^prefs$/, viewSettings],
  [/^shelf$/, viewShelf],
  [/^s-([a-z2-9]{20})$/, viewShared],
  [/^s-([a-z2-9]{20})-(\w+)$/, viewSharedBook],
];
function go(path, replace = false) {
  if (replace) location.replace('#' + path); else location.hash = path;
}
function back(fallback = 'home') {
  // 앱 안에서 이동해 왔다면 이전 화면으로, 아니면 지정한 화면으로
  if (render.count > 1) history.back();
  else go(fallback, true);
}
function render() {
  render.count = (render.count || 0) + 1;
  const path = decodeURIComponent(location.hash.slice(1)) || 'home';
  const app = $('#app');
  for (const [re, fn] of routes) {
    const m = path.match(re);
    if (m) {
      app.innerHTML = '';
      app.className = 'app view-enter';
      document.body.classList.remove('dark-room', 'welcome-room');
      setThemeColor('#f6f5f3');
      void app.offsetWidth; // restart animation
      fn(m, app);
      window.scrollTo(0, 0);
      return;
    }
  }
  go('home', true);
}
window.addEventListener('hashchange', render);
function setThemeColor(c) { // 폰 맨 위 상태 표시줄 색
  const m = document.querySelector('meta[name="theme-color"]');
  if (m) m.content = c;
}

function topbar({ title, sub, backTo, right = '' }) {
  return `<header class="topbar">
    ${backTo !== undefined ? `<button class="icon-btn" data-back="${backTo}" aria-label="뒤로">${ICONS.back}</button>` : ''}
    <div style="flex:1;${backTo !== undefined ? 'margin-left:12px' : ''}">
      ${title ? `<div class="title">${title}</div>` : ''}
      ${sub ? `<div class="sub">${sub}</div>` : ''}
    </div>
    ${right}
  </header>`;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-back]');
  if (b) back(b.dataset.back || 'home');
});

// ---------------------------------------------------------------- home
// 홈의 책 목록. 친구에게 보여 주는 책장(shared)도 같은 모양으로 그린다.
// shared 책에는 남긴 생각이 없고, 대신 마지막으로 손댄 날(last)이 들어 있다.
function homeSections(books, { href = (b) => `#book-${b.id}`, shared = false } = {}) {
  const activity = (b) => b.last || lastActivity(b);
  const reading = books.filter((b) => b.status === 'reading')
    .sort((a, b) => activity(b).localeCompare(activity(a)));
  const paused = books.filter((b) => b.status === 'paused');
  const want = books.filter((b) => b.status === 'want');
  const done = books.filter((b) => b.status === 'done')
    .sort((a, b) => (approxDate(b.endDate) || '').localeCompare(approxDate(a.endDate) || ''));
  const thisYear = String(new Date().getFullYear());
  const doneThisYear = done.filter((b) => (b.endDate || '').startsWith(thisYear)).length;
  const rating = (b) => (shared ? b.rating : b.review?.rating) || 0;

  const readingCard = (b) => {
    const started = dateKind(b.startDate) === 'unknown' ? '시작한 날 모름'
      : dateKind(b.startDate) === 'none' ? '' : `${fmtBookDate(b.startDate)} 시작`;
    let badge = '', last = '';
    if (!shared) {
      const memo = latestMemo(b);
      const idle = daysBetween(lastActivity(b));
      if (idle >= 30) badge = `<span class="badge stale">${idle}일째 쉬는 중</span>`;
      last = memo ? `<div class="last"><span><b>${relDays(memo.date)}</b>${esc(memo.text)}</span></div>`
        : `<div class="last"><b>아직 남긴 생각이 없어요</b></div>`;
    }
    return `<a class="book-card" href="${href(b)}">
      ${coverHTML(b)}
      <div class="info">
        <h3>${esc(b.title)}</h3>
        <div class="author">${esc(b.author)}</div>
        ${started || badge ? `<div class="meta">${started} ${badge}</div>` : ''}
        ${last}
      </div>
    </a>`;
  };
  const shelf = (list, cap) => list.length
    ? `<div class="panel"><div class="shelf">${list.map((b) => `<a href="${href(b)}">${coverHTML(b)}<div class="cap">${cap(b)}</div></a>`).join('')}</div></div>`
    : '';

  const html = `
    <div class="section-title">지금 읽고 있는 책 <span class="count">${reading.length}권</span></div>
    ${reading.length ? reading.map(readingCard).join('')
      : `<div class="panel empty">읽고 있는 책이 없어요.${shared ? '' : '<br>아래 + 버튼으로 책을 추가해 보세요.'}</div>`}

    ${paused.length ? `<div class="section-title">잠시 멈춘 책 <span class="count">${paused.length}권</span></div>
      ${shelf(paused, (b) => `${esc(b.title)}`)}` : ''}

    ${want.length ? `<div class="section-title">읽고 싶은 책 <span class="count">${want.length}권</span></div>
      ${shelf(want, (b) => `${esc(b.title)}`)}` : ''}

    <div class="section-title">다 읽은 책 <span class="count">${done.length}권</span></div>
    ${done.length ? shelf(done, (b) => `${rating(b) ? `<div class="stars-mini">${'★'.repeat(rating(b))}</div>` : ''}${esc(b.title)}`)
      : `<div class="panel empty">${shared ? '아직 다 읽은 책이 없어요.' : '완독한 책이 여기에 꽂혀요.'}</div>`}`;
  return { html, reading: reading.length, doneThisYear };
}

function viewHome(_, app) {
  if (needWelcome()) return viewWelcome(app);
  setBackground('home');
  const sec = homeSections(state.books);

  app.innerHTML = `
    ${topbar({ title: 'Project Book', sub: `읽는 중 ${sec.reading}권 · 올해 완독 ${sec.doneThisYear}권`,
      right: `<div class="top-actions"><button class="icon-btn" onclick="go('shelf')" aria-label="내 책장">${ICONS.shelf}</button>
        <button class="icon-btn" onclick="go('prefs')" aria-label="설정">${ICONS.gear}</button></div>` })}

    ${state.isSample ? `<div class="panel sample-note">
        <div>지금 보이는 책들은 둘러보기용 <b>예시</b>예요.<br>마음껏 눌러보고, 직접 쓸 준비가 되면 지워 주세요.</div>
        <button class="btn small" onclick="startFresh()">예시 지우고 시작하기</button>
      </div>` : ''}
    ${loginReminder() || backupReminder()}
    ${sec.html}

    <button class="fab" onclick="go('add')" aria-label="책 추가">+</button>
  `;
}

// ---------------------------------------------------------------- 처음 들어온 사람을 맞는 화면
// 어두운 방, 펜던트 조명 아래 가름끈이 삐져나온 책 더미. 카카오로 시작하거나 예시로 둘러본다.
const WELCOME_KEY = 'projectbook.welcomed';
let loggingIn = false; // 카카오에서 막 돌아와 로그인을 마무리하는 중
function needWelcome() {
  if (loggingIn || !state.isSample || sync.code) return false;
  try { return !localStorage.getItem(WELCOME_KEY); } catch (e) { return false; }
}
function markWelcomed() {
  try { localStorage.setItem(WELCOME_KEY, '1'); } catch (e) { /* */ }
}
const KAKAO_ICON = '<svg class="kakao-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2C6.6 3.2 2.3 6.7 2.3 11c0 2.8 1.8 5.2 4.6 6.6l-1 3.7c-.1.4.3.7.6.5l4.4-2.9c.4 0 .7.1 1.1.1 5.4 0 9.7-3.5 9.7-7.9S17.4 3.2 12 3.2z"/></svg>';
const WELCOME_SVG = `<svg class="wl-svg" viewBox="0 0 280 270" aria-hidden="true">
  <defs>
    <radialGradient id="wl-glow" cx="50%" cy="42%" r="55%">
      <stop offset="0" stop-color="#ffd99a" stop-opacity=".42"/><stop offset=".55" stop-color="#ffc874" stop-opacity=".1"/><stop offset="1" stop-color="#ffc874" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="wl-cone" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffe2a8" stop-opacity=".26"/><stop offset="1" stop-color="#ffe2a8" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="wl-shade" x1="0" x2="1">
      <stop offset="0" stop-color="#2f2a24"/><stop offset=".45" stop-color="#5d5443"/><stop offset="1" stop-color="#26211c"/>
    </linearGradient>
    <linearGradient id="wl-page" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#f6ecd9"/><stop offset="1" stop-color="#dcccb0"/></linearGradient>
  </defs>
  <g class="wl-light">
    <ellipse cx="140" cy="150" rx="150" ry="125" fill="url(#wl-glow)"/>
    <path d="M104 102 L176 102 L246 246 L34 246 Z" fill="url(#wl-cone)"/>
  </g>
  <g class="wl-lamp">
    <line x1="140" y1="0" x2="140" y2="58" stroke="#3a2f25" stroke-width="2"/>
    <rect x="135" y="54" width="10" height="10" rx="2" fill="#7a5f3e"/>
    <path d="M140 62 C116 64 104 80 100 101 L180 101 C176 80 164 64 140 62 Z" fill="url(#wl-shade)"/>
    <path d="M100 101 L180 101" stroke="#b59460" stroke-width="2"/>
    <ellipse class="wl-bulb" cx="140" cy="103" rx="16" ry="6.5" fill="#fff1cf"/>
  </g>
  <ellipse cx="140" cy="249" rx="96" ry="8" fill="#000" opacity=".35"/>
  <g class="wl-books">
    <g class="wl-b1">
      <rect x="62" y="220" width="156" height="26" rx="3" fill="#4b5a6c"/>
      <rect x="62" y="220" width="156" height="4" rx="2" fill="#fff" opacity=".12"/>
      <rect x="78" y="229" width="44" height="3" rx="1.5" fill="#d9c9a8" opacity=".7"/>
      <path d="M200 244 v20 l3 -4 l3 4 v-20 z" fill="#b5483f"/>
    </g>
    <g class="wl-b2">
      <rect x="76" y="198" width="134" height="22" rx="3" fill="#7d5450"/>
      <rect x="76" y="198" width="134" height="4" rx="2" fill="#fff" opacity=".12"/>
      <rect x="168" y="206" width="30" height="3" rx="1.5" fill="#ecd9c0" opacity=".7"/>
      <path d="M88 218 v18 l3 -4 l3 4 v-18 z" fill="#c0564a"/>
    </g>
    <g class="wl-b3">
      <rect x="70" y="179" width="138" height="19" rx="3" fill="#7f9a7c"/>
      <rect x="70" y="179" width="138" height="3.5" rx="1.7" fill="#fff" opacity=".14"/>
      <rect x="86" y="186" width="38" height="3" rx="1.5" fill="#f1ead8" opacity=".7"/>
    </g>
    <g class="wl-open">
      <path d="M92 176 Q116 160 140 168 Q164 160 188 176 L188 180 Q164 166 140 174 Q116 166 92 180 Z" fill="url(#wl-page)"/>
      <path d="M140 168 L140 174" stroke="#b9a684" stroke-width="1"/>
      <path d="M102 171 Q118 163 133 167 M104 175 Q119 168 133 171 M147 167 Q162 163 178 171 M147 171 Q161 168 176 175" stroke="#a8977a" stroke-width=".8" fill="none" opacity=".7"/>
      <path d="M152 172 v22 l3 -4 l3 4 v-22 z" fill="#b5483f"/>
    </g>
  </g>
</svg>`;
function viewWelcome(app) {
  document.body.classList.add('welcome-room');
  $('#bg').style.backgroundImage = ''; // 배경은 CSS 의 어두운 방
  setThemeColor('#1d1712');
  app.className = 'app welcome';
  const canLogin = SERVER && loginAvailable !== false;
  app.innerHTML = `
    <div class="wl-hero">
      <div class="wl-art">${WELCOME_SVG}</div>
      <h1 class="wl-title">Project Book</h1>
      <p class="wl-tag">여러 권을 함께 읽는 사람의 독서 기록</p>
      <p class="wl-sub">읽는 중 · 남긴 생각 · 다 읽은 책</p>
    </div>
    <div class="wl-actions">
      ${canLogin ? `<button class="btn kakao wl-btn" onclick="loginKakao()">${KAKAO_ICON}카카오로 시작하기</button>` : ''}
      <button class="btn wl-btn wl-ghost" onclick="welcomeLook()">${canLogin ? '로그인 없이 둘러보기' : '시작하기'}</button>
      <button class="wl-link" onclick="welcomeRestore()">연동 코드나 백업 파일로 불러오기</button>
    </div>`;
}
window.welcomeLook = () => { markWelcomed(); render(); };
window.welcomeRestore = () => { markWelcomed(); go('prefs'); };

// 책이 있는데 한 달 넘게 백업하지 않았으면 홈에서 살짝 알려 준다
function backupReminder() {
  if (state.isSample || !state.books.length) return '';
  const firstDay = state.books.map((b) => b.createdAt).filter(Boolean).sort()[0];
  const since = state.lastBackup || firstDay;
  const days = daysBetween(since);
  if (days < 30) return '';
  return `<div class="panel sample-note">
    <div>${state.lastBackup ? `마지막 백업이 <b>${days}일 전</b>이에요.` : '아직 백업한 적이 없어요.'} 기록을 지키려면 가끔 백업해 두세요.</div>
    <button class="btn small" onclick="exportBackup()">지금 백업하기</button>
  </div>`;
}

// ---------------------------------------------------------------- 책장
// 지금 읽는 책은 표지가 보이게 세워 두고, 나머지는 책등이 보이게 꽂아 둔다.
const spineColors = {}; // 책 id → 표지에서 뽑은 색 (화면을 열 때마다 다시 계산하지 않게)
function smallHash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
// 표지 그림의 평균 색을 책등 색으로 (조금 차분하게)
function coverColor(url) {
  return new Promise((resolve) => {
    const img = new Image();
    if (/^https:/.test(url)) img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = 12; c.height = 18;
        const g = c.getContext('2d');
        g.drawImage(img, 0, 0, 12, 18);
        const d = g.getImageData(0, 0, 12, 18).data;
        let r = 0, gg = 0, b = 0, n = 0;
        for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; n++; }
        const mix = (v) => Math.round((v / n) * 0.88 + 128 * 0.12);
        resolve('#' + [mix(r), mix(gg), mix(b)].map((v) => v.toString(16).padStart(2, '0')).join(''));
      } catch (e) { resolve(null); }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}
function spineHTML(b) {
  const h = smallHash(b.id);
  const height = 146 + (h % 38);                       // 146~183px
  const width = Math.min(46, 30 + Math.round(b.title.length * 0.8) + ((h >> 8) % 7));
  const color = spineColors[b.id] || (/^#[0-9a-f]{6}$/i.test(b.tint || '') ? b.tint : COVER_TINTS[h % COVER_TINTS.length]);
  const dark = isDarkColor(color);
  const stars = b.status === 'done' && b.review?.rating ? `<i class="sp-star">${'★'.repeat(b.review.rating)}</i>` : '';
  const ribbon = b.status === 'reading' ? '<i class="sp-ribbon"></i>' : ''; // 읽는 중인 책은 위로 가름끈이 삐져나온다
  return `<a class="spine ${dark ? 'dark' : ''}" href="#book-${b.id}" data-id="${b.id}"
      style="--h:${height}px;--w:${width}px;--c:${color}" title="${esc(b.title)}">
      ${ribbon}<span class="sp-title">${esc(b.title)}</span>${stars}</a>`;
}
function faceHTML(b) {
  return `<a class="face" href="#book-${b.id}">${coverHTML(b, 'shelf-cover')}</a>`;
}
// 어두운 방에 조명 하나. 조명을 누르면 켜고 끈다 (이 기기에만 기억)
const LAMP_KEY = 'projectbook.lamp';
const lampOn = () => { try { return localStorage.getItem(LAMP_KEY) !== 'off'; } catch (e) { return true; } };
const LAMP_SVG = `<svg class="lamp-svg" viewBox="0 0 120 110" aria-hidden="true">
  <line x1="60" y1="0" x2="60" y2="44" stroke="#2b221b" stroke-width="2"/>
  <rect x="55" y="40" width="10" height="10" rx="2" fill="#6b5236"/>
  <path d="M60 48 C 38 50, 26 66, 22 84 L 98 84 C 94 66, 82 50, 60 48 Z" fill="url(#shade)"/>
  <path d="M22 84 L 98 84" stroke="#a88a58" stroke-width="2"/>
  <ellipse class="bulb" cx="60" cy="86" rx="15" ry="7"/>
  <defs><linearGradient id="shade" x1="0" x2="1">
    <stop offset="0" stop-color="#2f2a24"/><stop offset=".45" stop-color="#57503f"/><stop offset="1" stop-color="#26211c"/>
  </linearGradient></defs></svg>`;
function viewShelf(_, app) {
  document.body.classList.add('dark-room');
  $('#bg').style.backgroundImage = 'radial-gradient(ellipse 70% 45% at 50% 18%, rgba(120, 88, 52, .35), transparent 70%), linear-gradient(180deg, #1b1510, #120e0b)';
  const by = (st) => state.books.filter((b) => b.status === st);
  const reading = by('reading').sort((a, b) => lastActivity(b).localeCompare(lastActivity(a)));
  const done = by('done').sort((a, b) => (approxDate(a.endDate) || '').localeCompare(approxDate(b.endDate) || ''));
  const groups = [
    ['지금 읽는 책', reading, spineHTML],
    ['다 읽은 책', done, spineHTML],
    ['잠시 멈춘 책', by('paused'), spineHTML],
    ['읽고 싶은 책', by('want'), spineHTML],
  ].filter(([, list]) => list.length);

  app.innerHTML = `
    ${topbar({ backTo: 'home', title: '내 책장', sub: `모두 ${state.books.length}권 · 다 읽은 책 ${done.length}권` })}
    <div class="room ${lampOn() ? 'lit' : ''}">
    <button class="lamp" id="lamp" aria-label="조명 켜고 끄기">${LAMP_SVG}</button>
    <div class="light-cone"></div>
    <div class="bookcase">
      ${groups.length ? groups.map(([name, list, fn]) => `
        <div class="shelf-label"><span>${name} · ${list.length}권</span></div>
        <div class="shelf-books">${list.map(fn).join('')}</div>`).join('')
        : '<div class="shelf-books"></div>'}
    </div>
    </div>
    ${groups.length ? '' : '<div class="panel empty">아직 책장이 비어 있어요.<br>홈에서 + 버튼으로 책을 꽂아 보세요.</div>'}
  `;

  $('#lamp').onclick = () => {
    const on = !lampOn();
    try { localStorage.setItem(LAMP_KEY, on ? 'on' : 'off'); } catch (e) { /* */ }
    $('.room').classList.toggle('lit', on);
  };
  // 표지가 있는 책은 표지 색으로 책등을 칠한다
  for (const b of state.books) {
    if (!b.cover || spineColors[b.id]) continue;
    coverColor(b.cover).then((c) => {
      if (!c) return;
      spineColors[b.id] = c;
      const el = app.querySelector(`.spine[data-id="${b.id}"]`);
      if (!el) return;
      el.style.setProperty('--c', c);
      el.classList.toggle('dark', isDarkColor(c));
    });
  }
}

// ---------------------------------------------------------------- book detail
const STATUS_LABEL = { reading: '읽는 중', done: '다 읽음', want: '읽고 싶음', paused: '잠시 멈춤' };

function viewBook(m, app) {
  const b = bookById(m[1]);
  if (!b) return go('home', true);
  setBackground('book');
  const memos = [...b.memos].sort((x, y) => (y.date + y.id).localeCompare(x.date + x.id));
  // 다 읽은 책이고 두 날짜가 정확할 때만 걸린 기간을 보여 준다
  const span = b.status === 'done' && dateKind(b.startDate) === 'day' && dateKind(b.endDate) === 'day'
    ? (daysBetween(b.startDate, b.endDate) + 1) + '일' : '';

  let actions = '';
  if (b.status === 'reading') actions = `
      <button class="btn rose" onclick="go('memo-${b.id}')">생각 남기기</button>
      <button class="btn light" onclick="finishBook('${b.id}')">다 읽었어요</button>`;
  else if (b.status === 'want' || b.status === 'paused') actions = `
      <button class="btn sage" onclick="startBook('${b.id}')">${b.status === 'paused' ? '다시 읽기' : '읽기 시작'}</button>
      ${b.status === 'paused' ? `<button class="btn light" onclick="go('memo-${b.id}')">생각 남기기</button>` : ''}`;
  else if (b.status === 'done') actions = `
      <button class="btn rose" onclick="go('review-${b.id}')">${b.review ? '읽은 후의 생각 고치기' : '읽은 후의 생각 남기기'}</button>
      <button class="btn light" onclick="go('memo-${b.id}')">생각 더하기</button>`;

  app.innerHTML = `
    ${topbar({ backTo: 'home', right: `<button class="icon-btn" onclick="go('edit-${b.id}')" aria-label="책 정보 수정">${ICONS.edit}</button>` })}
    <div class="panel">
      <div class="detail-head">
        ${coverHTML(b, 'lg')}
        <div>
          <h1>${esc(b.title)}</h1>
          <div class="author">${esc(b.author)}</div>
          <span class="status-chip status-${b.status}">${STATUS_LABEL[b.status]}</span>
        </div>
      </div>
      <div class="dates${span ? '' : ' two'}">
        <div><div class="k">시작한 날</div><div class="v">${fmtBookDate(b.startDate, true)}</div></div>
        <div><div class="k">다 읽은 날</div><div class="v">${fmtBookDate(b.endDate, true)}</div></div>
        ${span ? `<div><div class="k">다 읽는 데</div><div class="v">${span}</div></div>` : ''}
      </div>
      <div class="actions">${actions}</div>
    </div>

    ${b.status === 'done' ? `
      <div class="section-title">읽은 후에 남긴 생각</div>
      ${b.review ? `<div class="panel review-box">
          <div class="stars">${stars(b.review.rating)}</div>
          <div class="text">${esc(b.review.text)}</div>
          <div class="when">${fmtDate(b.review.date)} 씀</div>
        </div>`
      : `<div class="panel empty">다 읽은 뒤의 생각을 남겨 보세요.<br><br><button class="btn rose small" onclick="go('review-${b.id}')">읽은 후의 생각 남기기</button></div>`}` : ''}

    <div class="section-title">읽으며 남긴 생각 <span class="count">${memos.length}개</span></div>
    ${memos.length ? `<div class="panel"><div class="timeline">
      ${memos.map((mm) => `<div class="memo">
        <div class="when">${fmtDate(mm.date)}${mm.page ? `<span class="page">p.${esc(mm.page)}</span>` : ''}
          <button class="edit" onclick="go('memo-${b.id}-${mm.id}')">고치기</button></div>
        <div class="text">${esc(mm.text)}</div>
      </div>`).join('')}
    </div></div>` : `<div class="panel empty">책을 읽다 떠오른 생각을 짧게 적어 두세요.</div>`}
  `;
}

window.startBook = (id) => {
  const b = bookById(id);
  b.status = 'reading';
  if (dateKind(b.startDate) === 'none') b.startDate = today();
  save(); toast('읽기 시작! 오늘 날짜로 기록했어요'); render();
};
window.finishBook = (id) => {
  const b = bookById(id);
  b.status = 'done'; b.endDate = today();
  save(); toast('완독을 축하해요 🎉');
  go('review-' + id);
};

// ---------------------------------------------------------------- memo
function viewMemo(m, app) {
  const b = bookById(m[1]);
  if (!b) return go('home', true);
  setBackground('memo');
  const existing = m[2] ? b.memos.find((x) => x.id === m[2]) : null;
  const memo = existing || { date: today(), page: '', text: '' };

  app.innerHTML = `
    ${topbar({ backTo: 'book-' + b.id })}
    <div class="form-title">${existing ? '생각 고치기' : '오늘의 생각'}</div>
    <div class="form-sub">《${esc(b.title)}》</div>
    <div class="panel">
      <div class="row">
        <div class="field"><label>날짜</label><input class="input" type="date" id="f-date" value="${memo.date}"></div>
        <div class="field narrow"><label>쪽수 (선택)</label><input class="input" id="f-page" inputmode="numeric" placeholder="예: 132" value="${esc(memo.page)}"></div>
      </div>
      <div class="field"><label>떠오른 생각</label>
        <textarea class="input handwrite" id="f-text" placeholder="마음에 남은 문장, 떠오른 생각...">${esc(memo.text)}</textarea></div>
      <div class="actions">
        ${existing ? `<button class="btn danger" id="del">지우기</button>` : ''}
        <button class="btn rose" id="ok">남기기</button>
      </div>
    </div>`;

  $('#ok').onclick = () => {
    const text = $('#f-text').value.trim();
    if (!text) return toast('내용을 적어 주세요');
    const data = { date: $('#f-date').value || today(), page: $('#f-page').value.trim(), text };
    if (existing) Object.assign(existing, data);
    else b.memos.push({ id: uid(), ...data });
    save(); toast('생각을 남겼어요');
    back('book-' + b.id);
  };
  if (existing) $('#del').onclick = async () => {
    if (!(await ask('이 생각을 지울까요?'))) return;
    b.memos = b.memos.filter((x) => x !== existing);
    save(); toast('지웠어요'); back('book-' + b.id);
  };
  if (!existing) setTimeout(() => $('#f-text').focus(), 300);
}

// ---------------------------------------------------------------- review
function viewReview(m, app) {
  const b = bookById(m[1]);
  if (!b) return go('home', true);
  setBackground('review');
  const r = b.review || { rating: 0, text: '', date: today() };
  let rating = r.rating;

  app.innerHTML = `
    ${topbar({ backTo: 'book-' + b.id })}
    <div class="form-title">읽은 후에 남긴 생각</div>
    <div class="form-sub">《${esc(b.title)}》 · ${fmtBookDate(b.startDate, true)} ~ ${fmtBookDate(b.endDate, true)}</div>
    <div class="panel">
      <div class="field"><label>별점 (선택)</label>
        <div class="star-input" id="stars">${[1, 2, 3, 4, 5].map((i) => `<button data-v="${i}" aria-label="${i}점">★</button>`).join('')}</div></div>
      <div class="field"><label>이 책을 덮고 난 뒤의 생각</label>
        <textarea class="input" id="f-text" style="min-height:300px" placeholder="이 책은 나에게 어떤 책이었나요?">${esc(r.text)}</textarea></div>
      ${b.memos.length ? `<div class="hint">읽는 동안 남긴 생각 ${b.memos.length}개가 책 페이지에 함께 보관돼요.</div>` : ''}
      <div class="actions"><button class="btn rose" id="ok">저장하기</button></div>
    </div>`;

  const paint = () => [...$('#stars').children].forEach((el) => el.classList.toggle('on', +el.dataset.v <= rating));
  paint();
  $('#stars').onclick = (e) => {
    const v = e.target.closest('button')?.dataset.v;
    if (!v) return;
    rating = rating === +v ? 0 : +v; paint();
  };
  $('#ok').onclick = () => {
    const text = $('#f-text').value.trim();
    if (!text && !rating) return toast('한 줄이라도 남겨 주세요');
    b.review = { rating, text, date: b.review?.date || today() };
    save(); toast('읽은 후의 생각을 남겼어요');
    back('book-' + b.id);
  };
}

// ---------------------------------------------------------------- add / edit book
function bookForm(app, id) {
  const b = id ? bookById(id) : null;
  if (id && !b) return go('home', true);
  setBackground('form');
  const d = b ? { ...b } : { title: '', author: '', cover: null, status: 'reading', startDate: today(), endDate: '' };
  let cover = d.cover;
  let status = d.status;
  let tint = d.tint || COVER_TINTS[state.books.length % COVER_TINTS.length];
  let shape = d.coverStyle || 'plain';

  app.innerHTML = `
    ${topbar({ backTo: b ? 'book-' + b.id : 'home' })}
    <div class="form-title">${b ? '책 정보 고치기' : '새 책 꽂기'}</div>
    <div class="panel">
      ${searchBoxHTML()}
      <div class="field cover-pick">
        <div id="cover-prev"></div>
        <div>
          <label class="btn light small" style="display:inline-block">표지 사진 사진첩에서 고르기
            <input type="file" accept="image/*" id="f-cover" hidden></label>
          <div class="hint" id="cover-hint"></div>
          <button class="btn light small" id="rm-cover" style="margin-top:6px">다른 표지 고르기</button>
        </div>
      </div>
      <div class="field" id="cover-opts">
        <label>표지 색</label>
        <div class="swatches" id="f-tint">${COVER_COLORS.map((c) => `<button type="button" data-v="${c}" style="background:${c}" aria-label="표지 색 ${c}"></button>`).join('')}</div>
        <label style="margin-top:14px">표지 모양</label>
        <div class="shapes" id="f-shape"></div>
      </div>
      <div class="field"><label>책 제목</label><input class="input" id="f-title" value="${esc(d.title)}" placeholder="제목"></div>
      <div class="field"><label>지은이</label><input class="input" id="f-author" value="${esc(d.author)}" placeholder="지은이"></div>
      <div class="field"><label>상태</label>
        <div class="seg" id="f-status">${Object.entries(STATUS_LABEL).map(([k, v]) => `<button data-v="${k}">${v}</button>`).join('')}</div></div>
      ${fuzzyField('start', '시작한 날', d.startDate)}
      ${fuzzyField('end', '다 읽은 날', d.endDate)}
      <div class="actions"><button class="btn rose" id="ok">${b ? '저장하기' : '책장에 꽂기'}</button></div>
      ${b ? `<div class="actions"><button class="btn danger" id="del">이 책 지우기</button></div>` : ''}
    </div>`;

  const paintCover = () => {
    $('#cover-prev').innerHTML = coverHTML({ title: $('#f-title').value || '제목', cover, tint, coverStyle: shape });
    $('#cover-opts').hidden = !!cover;
    $('#rm-cover').hidden = !cover;
    $('#cover-hint').textContent = cover ? '사진 표지를 쓰고 있어요' : '사진 대신 아래에서 색과 모양을 골라도 돼요';
    [...$('#f-tint').children].forEach((el) => el.classList.toggle('on', el.dataset.v === tint));
    $('#f-shape').innerHTML = COVER_STYLES.map(([k, n]) => `<button type="button" data-v="${k}" class="${k === shape ? 'on' : ''}">
      ${coverHTML({ title: '', tint, coverStyle: k }, 'mini')}<span>${n}</span></button>`).join('');
  };
  $('#f-tint').onclick = (e) => {
    const v = e.target.closest('button')?.dataset.v;
    if (v) { tint = v; paintCover(); }
  };
  $('#f-shape').onclick = (e) => {
    const v = e.target.closest('button')?.dataset.v;
    if (v) { shape = v; paintCover(); }
  };
  const paintStatus = () => {
    [...$('#f-status').children].forEach((el) => el.classList.toggle('on', el.dataset.v === status));
    $('#fz-start').hidden = status === 'want';
    $('#fz-end').hidden = status !== 'done';
  };
  bindFuzzy($('#fz-start')); bindFuzzy($('#fz-end'));
  paintCover(); paintStatus();
  $('#f-title').oninput = paintCover;
  $('#f-status').onclick = (e) => {
    const v = e.target.closest('button')?.dataset.v;
    if (!v) return;
    status = v; paintStatus();
  };
  $('#f-cover').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    cover = await resizeImage(f, 360, 0.8); paintCover();
  };
  // 사진 표지를 빼고 색·모양 고르기를 보여 준다
  $('#rm-cover').onclick = () => {
    cover = null; paintCover();
    $('#cover-opts').scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  bindSearch((pick) => {
    $('#f-title').value = pick.title;
    $('#f-author').value = pick.author;
    paintCover();
    if (pick.thumb) {
      coverFromUrl(pick.thumb).then((c) => { if (c) { cover = c; paintCover(); } });
    }
  }, (q) => {
    // 직접 입력: 검색어를 제목 칸에 넣고 지은이 칸으로
    if (q && !$('#f-title').value.trim()) $('#f-title').value = q;
    paintCover();
    $('#f-title').scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => ($('#f-title').value.trim() ? $('#f-author') : $('#f-title')).focus(), 350);
  });

  $('#ok').onclick = () => {
    const title = $('#f-title').value.trim();
    if (!title) return toast('책 제목을 적어 주세요');
    const data = {
      title, author: $('#f-author').value.trim(), cover, status, tint, coverStyle: shape,
      startDate: status === 'want' ? '' : readFuzzy($('#fz-start')),
      endDate: status === 'done' ? readFuzzy($('#fz-end')) : '',
    };
    if (b) {
      Object.assign(b, data);
      save(); toast('고쳤어요'); back('book-' + b.id);
    } else {
      const nb = { id: uid(), createdAt: today(), memos: [], review: null, ...data };
      state.books.push(nb);
      save(); toast('책장에 꽂았어요'); go('book-' + nb.id, true);
    }
  };
  if (b) $('#del').onclick = async () => {
    if (!(await ask(`《${b.title}》과 읽으며 남긴 생각, 읽은 후에 남긴 생각을 모두 지울까요?`))) return;
    state.books = state.books.filter((x) => x !== b);
    save(); toast('지웠어요'); go('home', true);
  };
}

// 날짜 입력: 날짜 / 몇 월쯤 / 몇 년쯤 / 모름
const FZ_MODES = [['day', '날짜'], ['month', '몇 월쯤'], ['year', '몇 년쯤'], ['unknown', '모름']];
function fuzzyField(key, label, value) {
  const k = dateKind(value);
  const mode = k === 'none' ? 'day' : k;
  const [y, m] = (value || '').split('-');
  const nowY = new Date().getFullYear();
  const yearOpts = (sel) => Array.from({ length: 60 }, (_, i) => nowY - i)
    .map((v) => `<option value="${v}" ${+sel === v ? 'selected' : ''}>${v === nowY ? '올해' : `${v}년`}</option>`).join('');
  const monthOpts = (sel) => Array.from({ length: 12 }, (_, i) => i + 1)
    .map((v) => `<option value="${String(v).padStart(2, '0')}" ${+sel === v ? 'selected' : ''}>${v}월</option>`).join('');
  return `<div class="field fz" id="fz-${key}" data-mode="${mode}">
    <label>${label}</label>
    <div class="seg seg-sm">${FZ_MODES.map(([v, t]) => `<button type="button" data-m="${v}">${t}</button>`).join('')}</div>
    <div class="fz-in fz-day"><input class="input" type="date" value="${k === 'day' ? value : today()}"></div>
    <div class="fz-in fz-month row"><select class="input fz-y">${yearOpts(y || nowY)}</select>
      <select class="input fz-m">${monthOpts(k === 'month' ? m : new Date().getMonth() + 1)}</select></div>
    <div class="fz-in fz-year"><select class="input fz-y">${yearOpts(y || nowY)}</select></div>
    <div class="fz-in fz-unknown hint">언제인지 몰라도 괜찮아요. 나중에 생각나면 고칠 수 있어요.</div>
  </div>`;
}
function bindFuzzy(el) {
  const paint = () => {
    el.querySelectorAll('.seg button').forEach((b) => b.classList.toggle('on', b.dataset.m === el.dataset.mode));
    el.querySelectorAll('.fz-in').forEach((d) => { d.hidden = !d.classList.contains('fz-' + el.dataset.mode); });
  };
  el.querySelector('.seg').onclick = (e) => {
    const m = e.target.closest('button')?.dataset.m;
    if (m) { el.dataset.mode = m; paint(); }
  };
  paint();
}
function readFuzzy(el) {
  switch (el.dataset.mode) {
    case 'day': return el.querySelector('.fz-day input').value || today();
    case 'month': return `${el.querySelector('.fz-month .fz-y').value}-${el.querySelector('.fz-month .fz-m').value}`;
    case 'year': return el.querySelector('.fz-year .fz-y').value;
    default: return '?';
  }
}

// ---------------------------------------------------------------- 책 검색 (카카오)
const KAKAO_KEY = 'projectbook.kakaoKey';
function getKakaoKey() { try { return localStorage.getItem(KAKAO_KEY) || ''; } catch (e) { return ''; } }
function setKakaoKey(k) { try { if (k) localStorage.setItem(KAKAO_KEY, k); else localStorage.removeItem(KAKAO_KEY); } catch (e) { /* */ } }

// 심부름 서버가 있으면 서버에게 부탁하고(키 필요 없음), 없으면 설정에 넣은 카카오 키로 직접 찾는다
const canSearch = () => !!(SERVER || getKakaoKey());
async function searchBooks(query, key = getKakaoKey()) {
  const viaServer = SERVER && !(key && key !== getKakaoKey());
  const url = viaServer
    ? SERVER + '/search?q=' + encodeURIComponent(query)
    : 'https://dapi.kakao.com/v3/search/book?size=20&query=' + encodeURIComponent(query);
  let res;
  try {
    res = await fetch(url, viaServer ? {} : { headers: { Authorization: 'KakaoAK ' + key } });
  } catch (e) {
    throw new Error('검색 서버에 연결하지 못했어요. 인터넷을 확인해 주세요');
  }
  if (res.status === 401 && !viaServer) throw new Error('키가 맞지 않아요. REST API 키를 다시 확인해 주세요');
  if (!res.ok) {
    let msg = '';
    try { const j = await res.json(); msg = j.message || j.error || ''; } catch (e) { /* */ }
    throw new Error(`검색이 안 돼요 (${res.status}) ${msg}`.trim());
  }
  const data = await res.json();
  return (data.documents || []).map((d) => ({
    title: String(d.title || '').trim(),
    author: (d.authors || []).join(', '),
    publisher: String(d.publisher || ''),
    year: String(d.datetime || '').slice(0, 4),
    thumb: String(d.thumbnail || '').replace(/^http:/, 'https:'),
  })).filter((d) => d.title);
}

function searchBoxHTML() {
  if (!canSearch()) {
    return `<div class="hint search-hint">제목을 다 치기 번거롭다면 <a href="#prefs">설정 → 책 검색</a>에서 카카오 키를 넣어 보세요. 검색해서 고를 수 있어요.</div>`;
  }
  return `<div class="field" id="search-box">
    <label>책 검색</label>
    <form class="search-row" id="search-form">
      <input class="input" id="q" type="search" enterkeyhint="search" autocomplete="off" placeholder="제목이나 지은이 (예: 노인과 바다)">
      <button class="btn small" type="submit">검색</button>
    </form>
    <div id="results"></div>
    <div class="hint" id="search-tip">검색에 안 나오는 책은 아래 <b>책 제목</b> 칸에 직접 적어도 돼요.</div>
  </div>`;
}

function bindSearch(onPick, onManual) {
  const form = $('#search-form');
  if (!form) return;
  let items = [];
  let lastQ = '';
  // 검색에 없을 때: 검색어를 제목 칸에 옮겨 직접 입력으로
  const manualBtn = (q) => `<button type="button" class="manual" data-manual="1">
      찾는 책이 없나요? <b>${q ? `‘${esc(q)}’ 제목으로 ` : ''}직접 입력하기</b></button>`;
  form.onsubmit = async (e) => {
    e.preventDefault();
    const q = $('#q').value.trim();
    if (!q) return;
    $('#q').blur();
    lastQ = q;
    $('#search-tip').hidden = true;
    $('#results').innerHTML = '<div class="hint">찾는 중…</div>';
    try {
      items = await searchBooks(q);
      $('#results').innerHTML = items.length
        ? `<div class="results">${items.map((it, i) => `<button type="button" class="result" data-i="${i}">
            ${/^https:\/\//.test(it.thumb) ? `<img src="${esc(it.thumb)}" alt="" loading="lazy">` : '<span class="noimg"></span>'}
            <span class="r-info"><b>${esc(it.title)}</b>
              <span>${esc([it.author, it.publisher, it.year].filter(Boolean).join(' · '))}</span></span>
          </button>`).join('')}${manualBtn(q)}</div>`
        : `<div class="no-result"><div class="hint">‘${esc(q)}’(으)로 찾은 책이 없어요. 해외 책이나 오래된 책은 안 나올 수 있어요.
            다른 말(원래 제목, 지은이 이름)로 찾아보거나 직접 입력해 주세요.</div>${manualBtn(q)}</div>`;
    } catch (err) {
      $('#results').innerHTML = `<div class="no-result"><div class="hint">${esc(err.message)}</div>${manualBtn(q)}</div>`;
    }
  };
  $('#results').onclick = (e) => {
    if (e.target.closest('[data-manual]')) {
      $('#results').innerHTML = '';
      $('#q').value = '';
      $('#search-tip').hidden = false;
      onManual(lastQ);
      return;
    }
    const i = e.target.closest('.result')?.dataset.i;
    if (i === undefined) return;
    const it = items[+i];
    $('#results').innerHTML = '';
    $('#q').value = '';
    $('#search-tip').hidden = false;
    onPick(it);
    toast('책 정보를 채웠어요');
  };
}

// 검색한 표지 그림을 폰에 저장해 두기 (그림 서버가 막으면 주소만 기억)
async function coverFromUrl(url) {
  if (!/^https:\/\//.test(url)) return null;
  const bigger = url.replace(/\/R\d+x\d+/, '/R360x520');
  for (const u of [bigger, url]) {
    try {
      const res = await fetch(u, { mode: 'cors' });
      if (!res.ok) continue;
      const blob = await res.blob();
      if (!blob.type.startsWith('image/')) continue;
      return await resizeImage(blob, 360, 0.82);
    } catch (e) { /* 다음 방법으로 */ }
  }
  return url;
}

function resizeImage(file, maxW, quality) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxW / img.width);
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL('image/jpeg', quality));
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

// ---------------------------------------------------------------- 기기 연동 (심부름 서버)
// 책 한 권, 배경 설정, 내 사진 배경 하나하나를 '항목'으로 보고, 바뀐 항목만 서버와 주고받는다.
// 같은 항목이 두 기기에서 바뀌었으면 나중에 고친 쪽이 이긴다.
// 연동 코드와 연동 기록은 백업 파일에 들어가지 않도록 따로 저장한다.
const SERVER = String(window.PB_CONFIG?.SERVER || '').replace(/\/+$/, '');
const SYNC_KEY = 'projectbook.sync';
let sync = loadSync();

function loadSync() {
  try {
    const s = JSON.parse(localStorage.getItem(SYNC_KEY) || 'null');
    if (s && s.code) return { since: 0, meta: {}, ...s };
  } catch (e) { /* */ }
  return { code: '', since: 0, meta: {} };
}
function saveSync() {
  try {
    if (sync.code) localStorage.setItem(SYNC_KEY, JSON.stringify(sync));
    else localStorage.removeItem(SYNC_KEY);
  } catch (e) { console.error(e); }
}
function hashStr(str) { // 내용이 바뀌었는지만 알면 되는 짧은 지문
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36) + ':' + str.length.toString(36);
}
function syncItems(s = state) {
  const m = new Map();
  for (const b of s.books) m.set('book:' + b.id, b);
  m.set('settings:main', { backgrounds: s.backgrounds, share: s.share }); // share: 친구에게 보여 주는 링크 (없으면 빠짐)
  for (const [k, v] of Object.entries(s.customBgs || {})) m.set('bg:' + k, v);
  return m;
}
// 저장할 때마다 무엇이 바뀌었는지 기록해 둔다
function trackChanges(at = Date.now()) {
  if (!sync.code || state.isSample) return false;
  const items = syncItems();
  let changed = false;
  for (const [k, v] of items) {
    const h = hashStr(JSON.stringify(v));
    const m = sync.meta[k];
    if (!m || m.h !== h) { sync.meta[k] = { h, t: at, d: 1 }; changed = true; }
  }
  for (const k in sync.meta) {
    if (!items.has(k) && sync.meta[k].h !== null) { sync.meta[k] = { h: null, t: at, d: 1 }; changed = true; }
  }
  if (changed) { saveSync(); scheduleSync(); }
  return changed;
}

async function callSync(code, since, changes) {
  let res;
  try {
    res = await fetch(SERVER + '/sync', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + code, 'Content-Type': 'application/json' },
      body: JSON.stringify({ since, changes }),
    });
  } catch (e) { throw new Error('연동 서버에 연결하지 못했어요. 인터넷을 확인해 주세요'); }
  let data = {};
  try { data = await res.json(); } catch (e) { /* */ }
  if (!res.ok) throw new Error(data.error || `연동이 안 돼요 (${res.status})`);
  return data;
}

// 서버에서 온 항목을 내 책장에 반영. 내 쪽이 더 최근에 고친 것이면 그대로 둔다.
function applyRemote(items) {
  let changed = false;
  for (const it of items) {
    const k = it.kind + ':' + it.id;
    const m = sync.meta[k];
    if (m && m.t >= it.updatedAt) continue;
    if (it.kind === 'book') {
      const i = state.books.findIndex((b) => b.id === it.id);
      if (it.deleted || !it.data) { if (i >= 0) state.books.splice(i, 1); }
      else if (i >= 0) state.books[i] = it.data;
      else state.books.push(it.data);
    } else if (it.kind === 'bg') {
      if (it.deleted || !it.data) delete state.customBgs[it.id];
      else state.customBgs[it.id] = it.data;
    } else if (it.kind === 'settings' && it.data?.backgrounds) {
      state.backgrounds = { ...state.backgrounds, ...it.data.backgrounds };
      if ('share' in it.data) state.share = it.data.share || null;
    }
    const now = syncItems().get(k);
    sync.meta[k] = { h: now === undefined ? null : hashStr(JSON.stringify(now)), t: it.updatedAt, d: 0 };
    changed = true;
  }
  if (changed) {
    // 아직 안 온 내 사진 배경을 가리키는 설정은 잠시 기본 배경으로 보이고, 사진이 오면 다시 맞춰진다
    const bgs = state.backgrounds;
    normalizeBackgrounds(state);
    state.backgrounds = bgs;
  }
  return changed;
}

let syncing = null, syncAgain = false, syncTimer = 0;
function scheduleSync(ms = 2500) {
  if (!SERVER || !sync.code) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => runSync().catch(() => {}), ms);
}
// 보낼 것을 보내고 받을 것을 받는다. 여러 번 눌러도 한 번씩 차례로.
async function runSync({ quiet = true } = {}) {
  if (!SERVER || !sync.code) return;
  if (syncing) { syncAgain = true; return syncing; }
  syncing = (async () => {
    let gotAny = false;
    try {
      for (let round = 0; round < 50; round++) {
        const items = syncItems();
        const dirty = Object.entries(sync.meta).filter(([, m]) => m.d);
        const changes = [];
        let bytes = 0;
        for (const [k, m] of dirty) {
          const [kind, ...rest] = k.split(':');
          const id = rest.join(':');
          const data = items.get(k);
          const c = data === undefined || m.h === null
            ? { kind, id, updatedAt: m.t, deleted: true }
            : { kind, id, updatedAt: m.t, data };
          const size = JSON.stringify(c).length;
          if (changes.length && (changes.length >= 150 || bytes + size > 3_000_000)) break;
          changes.push(c); bytes += size;
        }
        const res = await callSync(sync.code, sync.since, changes);
        for (const c of changes) {
          const m = sync.meta[c.kind + ':' + c.id];
          if (m && m.t === c.updatedAt) m.d = 0;
        }
        if (applyRemote(res.items || [])) gotAny = true;
        sync.since = res.rev || 0;
        sync.lastSync = Date.now();
        saveSync();
        if (gotAny) localStorage.setItem(STORE_KEY, JSON.stringify(state));
        const left = Object.values(sync.meta).some((m) => m.d);
        if (!res.more && !left) break;
      }
      sync.error = '';
    } catch (err) {
      sync.error = err.message;
      if (!quiet) toast(err.message);
      throw err;
    } finally {
      saveSync();
      syncing = null;
      if (gotAny) { refreshAfterSync(); scheduleShare(); }
      const st = $('#sync-status');
      if (st) st.textContent = syncStatusText();
      if (syncAgain) { syncAgain = false; scheduleSync(300); }
    }
  })();
  return syncing;
}
// 글을 쓰는 중인 화면은 건드리지 않는다
function refreshAfterSync() {
  const path = location.hash.slice(1) || 'home';
  if (/^(add|edit-|memo-|review-|s-)/.test(path)) return;
  render();
  if (path !== 'prefs') toast('다른 기기의 기록을 받아왔어요');
}

function newSyncCode() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 헷갈리는 0/O, 1/I 는 뺐다
  const r = crypto.getRandomValues(new Uint8Array(16));
  const s = [...r].map((x) => abc[x % 32]).join('');
  return `PB-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}`;
}
function cleanSyncCode(input) {
  const c = String(input || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!/^PB[A-Z0-9]{16}$/.test(c)) return '';
  return `PB-${c.slice(2, 6)}-${c.slice(6, 10)}-${c.slice(10, 14)}-${c.slice(14, 18)}`;
}

// 이 기기에서 처음 연동을 시작: 지금 책장을 모두 서버에 올린다
async function startSyncNew() {
  if (state.isSample) {
    if (!(await ask('지금 책장은 예시 책이에요. 예시를 지우고 빈 책장으로 연동을 시작할까요?', '시작하기'))) return;
    state = { version: 1, isSample: false, books: [], backgrounds: state.backgrounds, customBgs: state.customBgs };
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
  }
  sync = { code: newSyncCode(), since: 0, meta: {} };
  trackChanges();
  try {
    await runSync({ quiet: false });
    toast('연동을 시작했어요. 다른 기기에 코드를 넣어 주세요');
  } catch (e) { /* 메시지는 이미 보여 줌. 코드는 남겨 두고 다음에 다시 시도 */ }
  render();
}
// 다른 기기에서 만든 코드를 넣어서 합류
// login: 카카오 로그인으로 받은 코드 (서버 책장이 비어 있어도 된다)
async function joinSync(input, { login = false } = {}) {
  const code = cleanSyncCode(input);
  if (!code) return toast('코드를 다시 확인해 주세요 (PB-로 시작하는 20글자)');
  const done = login ? '카카오로 로그인했어요. 이제 기록이 지워져도 다시 로그인하면 돌아와요' : '';
  if (login && sync.code === code) { // 이 기기가 쓰던 코드를 카카오 계정에 묶었다
    sync.login = 'kakao'; sync.error = ''; saveSync();
    toast(done); scheduleSync(200);
    return render();
  }
  let first;
  try { first = await callSync(code, 0, []); } catch (e) { return toast(e.message); }
  if (!first.rev) {
    if (!login) return toast('이 코드로 저장된 기록이 없어요. 코드를 다시 확인해 주세요');
    // 처음 로그인했고 서버 책장이 비어 있다: 지금 이 기기의 책장을 올린다 (예시 책은 빼고)
    if (state.isSample) state = { version: 1, isSample: false, books: [], backgrounds: state.backgrounds, customBgs: state.customBgs };
    sync = { code, since: 0, meta: {}, login: 'kakao' };
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
    trackChanges();
    saveSync();
    try { await runSync({ quiet: false }); toast(done); } catch (e) { /* */ }
    return render();
  }
  const mine = state.isSample ? 0 : state.books.length;
  let keepMine = false;
  if (mine) {
    keepMine = await ask(`이 기기에 있는 책 ${mine}권도 연동된 책장에 합칠까요?`, '합치기', '합치지 않기');
    if (!keepMine && !(await ask(`그러면 이 기기의 책 ${mine}권은 지우고, 연동된 책장으로 바꿀게요.`, '바꾸기'))) return;
  }
  if (!keepMine) {
    state = { version: 1, isSample: false, books: [], backgrounds: { ...DEFAULT_BG }, customBgs: {}, lastBackup: state.lastBackup };
  }
  state.isSample = false;
  sync = { code, since: 0, meta: {}, login: login ? 'kakao' : '' };
  if (keepMine) {
    trackChanges();
    if (sync.meta['settings:main']) sync.meta['settings:main'] = { ...sync.meta['settings:main'], t: 1, d: 0 }; // 배경 설정은 연동된 쪽을 따른다
  }
  localStorage.setItem(STORE_KEY, JSON.stringify(state));
  saveSync();
  try {
    await runSync({ quiet: false });
    toast(login ? `카카오로 로그인했어요! 책 ${state.books.length}권` : `연동했어요! 책 ${state.books.length}권`);
  } catch (e) { /* */ }
  render();
}

// ---------------------------------------------------------------- 카카오 로그인
// 카카오 계정에 연동 코드를 묶어 두고, 다시 로그인하면 그 코드를 돌려받는다.
// 크롬 기록이 지워지거나 폰을 바꿔도 로그인만 하면 책장이 돌아온다.
let loginAvailable = null; // 서버에 카카오 로그인 준비가 됐는지 (null: 아직 모름)
const NUDGE_KEY = 'projectbook.loginNudge';
function checkLoginAvailable() {
  if (!SERVER) return;
  fetch(SERVER + '/').then((r) => r.json()).then((d) => {
    if (loginAvailable === !!d.login) return;
    loginAvailable = !!d.login;
    const path = location.hash.slice(1) || 'home';
    if (path === 'home' || path === 'prefs') render();
  }).catch(() => {});
}
window.loginKakao = () => {
  const nonce = randomText('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789', 32);
  try {
    sessionStorage.setItem('pb.loginNonce', nonce);
    sessionStorage.setItem('pb.loginBack', location.hash.slice(1) || 'home');
  } catch (e) { /* */ }
  location.href = `${SERVER}/auth/kakao/start?return=${encodeURIComponent(location.href.split('#')[0])}&nonce=${nonce}`;
};
// 카카오에서 돌아왔을 때 (#login-<표>.<nonce> 또는 #login-fail.<이유>)
async function finishLogin(frag) {
  const [ticket, why] = frag.split('.');
  let nonce = '';
  try { nonce = sessionStorage.getItem('pb.loginNonce') || ''; sessionStorage.removeItem('pb.loginNonce'); } catch (e) { /* */ }
  if (ticket === 'fail') {
    return toast(why === 'cancel' ? '로그인을 그만뒀어요' : why === 'notready' ? '카카오 로그인이 아직 준비되지 않았어요' : '카카오 로그인이 안 됐어요. 다시 해 주세요');
  }
  if (!nonce || nonce !== why) return toast('로그인을 다시 해 주세요');
  let res;
  try {
    res = await fetch(SERVER + '/auth/claim', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(sync.code ? { Authorization: 'Bearer ' + sync.code } : {}) },
      body: JSON.stringify({ ticket }),
    });
  } catch (e) { return toast('서버에 연결하지 못했어요. 인터넷을 확인해 주세요'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.code) return toast(data.error || '카카오 로그인이 안 됐어요. 다시 해 주세요');
  await joinSync(data.code, { login: true });
}
function kakaoButton(id = '', label = '카카오로 로그인') {
  return `<button class="btn kakao" ${id ? `id="${id}"` : ''} onclick="loginKakao()">${label}</button>`;
}
// 홈: 로그인하지 않았으면 기록을 지키도록 살짝 권한다 (나중에를 누르면 2주 동안 안 보임)
function loginReminder() {
  if (!loginAvailable || sync.login || state.isSample || !state.books.length) return '';
  let later = 0;
  try { later = +localStorage.getItem(NUDGE_KEY) || 0; } catch (e) { /* */ }
  if (Date.now() - later < 14 * 86400000) return '';
  return `<div class="panel sample-note">
    <div>지금 기록은 이 브라우저 안에만 있어요. <b>카카오로 로그인</b>해 두면 크롬 기록이 지워지거나 폰을 바꿔도 책장을 되살릴 수 있어요.</div>
    <div class="actions" style="margin-top:0">${kakaoButton()}<button class="btn light" onclick="loginLater()">나중에</button></div>
  </div>`;
}
window.loginLater = () => {
  try { localStorage.setItem(NUDGE_KEY, String(Date.now())); } catch (e) { /* */ }
  render();
};
function stopSync() {
  clearTimeout(syncTimer);
  sync = { code: '', since: 0, meta: {} };
  saveSync();
}

if (SERVER) {
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { scheduleSync(200); scheduleShare(); } });
  window.addEventListener('online', () => scheduleSync(500));
}

// ---------------------------------------------------------------- 친구에게 내 책장 보여주기
// 링크(#s-<공유 id>)를 받은 친구는 내 홈 화면을 그대로 보되, 보기만 할 수 있다.
// 서버에는 책의 제목·지은이·표지(작게)·날짜·별점만 올린다. 남긴 생각은 올리지 않는다.
// state.share = { id, key, name }: id 는 링크에 들어가고, key 는 이 책장 주인만 아는 열쇠.
// 연동 중이면 다른 기기도 같은 링크를 이어서 고친다 (설정 항목에 함께 실려 감).
const SHARE_META_KEY = 'projectbook.sharemeta'; // 서버에 무엇을 올려 두었는지 (이 기기에만)
let shareMeta = loadShareMeta();
function loadShareMeta() {
  try { return JSON.parse(localStorage.getItem(SHARE_META_KEY) || 'null') || { id: '', h: {} }; }
  catch (e) { return { id: '', h: {} }; }
}
function saveShareMeta() {
  try { localStorage.setItem(SHARE_META_KEY, JSON.stringify(shareMeta)); } catch (e) { /* */ }
}
function randomText(abc, n) {
  return [...crypto.getRandomValues(new Uint8Array(n))].map((x) => abc[x % abc.length]).join('');
}
function shareUrl(id = state.share?.id) {
  return location.href.split('#')[0] + '#s-' + id;
}
// 친구에게 보이는 책 한 권 (표지는 아직 원래 크기)
function shareSource(b) {
  return {
    id: b.id, title: b.title, author: b.author, status: b.status,
    startDate: b.startDate || '', endDate: b.endDate || '', createdAt: b.createdAt || '', last: lastActivity(b),
    cover: b.cover || null, tint: b.tint || '', coverStyle: b.coverStyle || '', rating: b.review?.rating || 0,
  };
}
// 폰에 저장된 표지 사진은 작게 줄여서 올린다 (홈에서 보이는 크기면 충분)
const smallCovers = new Map();
async function smallCover(cover) {
  if (!cover || !cover.startsWith('data:image/')) return cover;
  const k = hashStr(cover);
  if (!smallCovers.has(k)) {
    try { smallCovers.set(k, await resizeImage(await (await fetch(cover)).blob(), 200, 0.72)); }
    catch (e) { smallCovers.set(k, null); }
  }
  return smallCovers.get(k);
}
function shareHead() {
  const bg = state.backgrounds.home;
  return { name: state.share?.name || '', bg: BG_PRESETS.some((p) => p.id === bg) ? bg : '' };
}

async function callShare(method, id, key, body) {
  let res;
  try {
    res = await fetch(SERVER + '/share/' + id, {
      method,
      headers: { ...(key ? { Authorization: 'Bearer ' + key } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
  } catch (e) { throw new Error('서버에 연결하지 못했어요. 인터넷을 확인해 주세요'); }
  let data = {};
  try { data = await res.json(); } catch (e) { /* */ }
  if (!res.ok) { const err = new Error(data.error || `서버 오류 (${res.status})`); err.status = res.status; throw err; }
  return data;
}

let sharing = null, shareAgain = false, shareTimer = 0;
function scheduleShare(ms = 3000) {
  if (!SERVER || !state.share) return;
  clearTimeout(shareTimer);
  shareTimer = setTimeout(() => runShare().catch(() => {}), ms);
}
// 바뀐 책만 골라 올린다. 지운 책은 서버가 알아서 뺀다 (ids 에 없는 책).
async function runShare({ quiet = true } = {}) {
  if (!SERVER || !state.share) return;
  if (sharing) { shareAgain = true; return sharing; }
  sharing = (async () => {
    try {
      const sh = state.share;
      if (shareMeta.id !== sh.id) shareMeta = { id: sh.id, h: {} };
      const books = state.isSample ? [] : state.books;
      const ids = books.map((b) => b.id);
      const want = new Map(books.map((b) => [b.id, hashStr(JSON.stringify(shareSource(b)))]));
      const head = shareHead();
      const headHash = hashStr(JSON.stringify([head, ids]));
      let dirty = books.filter((b) => shareMeta.h[b.id] !== want.get(b.id));
      if (!dirty.length && shareMeta.head === headHash) return;
      do {
        const part = dirty.slice(0, 40);
        dirty = dirty.slice(40);
        const out = await Promise.all(part.map(async (b) => ({ ...shareSource(b), cover: await smallCover(b.cover) })));
        await callShare('PUT', sh.id, sh.key, { ...head, ids, books: out });
        if (state.share?.id !== sh.id) return; // 그새 링크를 껐다
        for (const b of part) shareMeta.h[b.id] = want.get(b.id);
        saveShareMeta();
      } while (dirty.length);
      for (const k in shareMeta.h) if (!want.has(k)) delete shareMeta.h[k];
      shareMeta.head = headHash;
      shareMeta.error = '';
      shareMeta.at = Date.now();
    } catch (err) {
      shareMeta.error = err.message;
      if (!quiet) toast(err.message);
      throw err;
    } finally {
      saveShareMeta();
      sharing = null;
      const st = $('#share-status');
      if (st) st.textContent = shareStatusText();
      if (shareAgain) { shareAgain = false; scheduleShare(300); }
    }
  })();
  return sharing;
}

async function startShare(name) {
  if (state.isSample) return toast('예시 책을 지우고 내 책을 넣은 뒤에 만들 수 있어요');
  const abc = 'abcdefghijkmnpqrstuvwxyz23456789';
  const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  state.share = { id: randomText(abc, 20), key: randomText(ABC, 40), name: String(name || '').trim().slice(0, 30) };
  shareMeta = { id: state.share.id, h: {} };
  save();
  clearTimeout(shareTimer);
  try {
    await runShare({ quiet: false });
    toast('링크를 만들었어요. 친구에게 보내 보세요');
    return true;
  } catch (e) {
    // 처음 올리기에 실패하면 링크를 만들지 않은 걸로 되돌린다
    state.share = null; save();
    return false;
  }
}
async function stopShare() {
  const sh = state.share;
  if (!sh) return;
  try { await callShare('DELETE', sh.id, sh.key); }
  catch (e) { if (e.status !== 403) return toast(e.message); }
  state.share = null;
  shareMeta = { id: '', h: {} };
  saveShareMeta();
  save();
  toast('링크를 껐어요. 이제 친구에게 보이지 않아요');
}
async function sendShareLink() {
  const url = shareUrl();
  const title = state.share?.name ? `${state.share.name}의 책장` : '내 책장';
  if (navigator.share) {
    try { await navigator.share({ title, text: `${title}을 구경해 보세요`, url }); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  await copyText(url, '#share-link');
}
async function copyText(text, el) {
  try { await navigator.clipboard.writeText(text); toast('링크를 복사했어요'); }
  catch (e) {
    const r = document.createRange(); r.selectNodeContents($(el));
    getSelection().removeAllRanges(); getSelection().addRange(r);
    toast('링크를 길게 눌러 복사해 주세요');
  }
}
function shareStatusText() {
  return sharing ? '친구 책장에 반영하는 중…'
    : shareMeta.error ? `반영이 안 됐어요: ${shareMeta.error}`
    : shareMeta.at ? `마지막 반영: ${agoText(shareMeta.at)}` : '';
}
function sharePanelHTML() {
  const intro = `링크를 받은 친구는 <b>내 홈 화면</b>을 그대로 볼 수 있어요. 보이는 건 책 <b>표지·제목·지은이·날짜·별점</b>뿐이고, 남긴 생각은 보이지 않아요. 친구는 보기만 할 수 있어요.`;
  if (!state.share) {
    return `<div class="section-title">친구에게 내 책장 보여주기</div>
      <div class="panel">
        <div style="font-size:14px;margin-bottom:12px">${intro}</div>
        <input class="input" id="share-name" maxlength="30" autocomplete="off" placeholder="친구에게 보일 내 이름 (안 써도 돼요)">
        <button class="btn" id="share-new" style="width:100%;margin-top:10px">공유 링크 만들기</button>
      </div>`;
  }
  return `<div class="section-title">친구에게 내 책장 보여주기</div>
    <div class="panel">
      <div style="font-size:14px;margin-bottom:10px">${intro} 책을 고치면 친구 화면에도 저절로 반영돼요.</div>
      <div class="sync-code share-link" id="share-link">${esc(shareUrl())}</div>
      <div class="hint" style="margin:8px 0 12px" id="share-status">${esc(shareStatusText())}</div>
      <div class="actions" style="margin-top:0">
        <button class="btn light" id="share-copy">링크 복사</button>
        <button class="btn" id="share-send">링크 보내기</button>
      </div>
      <form class="search-row" id="share-rename" style="margin-top:14px">
        <input class="input" id="share-name" maxlength="30" autocomplete="off" placeholder="친구에게 보일 내 이름" value="${esc(state.share.name || '')}">
        <button class="btn small light" type="submit">이름 바꾸기</button>
      </form>
      <button class="btn light" id="share-stop" style="width:100%;margin-top:12px">링크 끄기</button>
      <div class="hint">링크를 끄면 이미 받은 친구도 더 볼 수 없어요. 다시 만들면 새 링크가 생겨요.</div>
    </div>`;
}
function bindSharePanel(paint) {
  if (!SERVER) return;
  const btn = $('#share-new');
  if (btn) btn.onclick = async () => {
    btn.disabled = true; btn.textContent = '만드는 중…';
    await startShare($('#share-name').value);
    paint();
  };
  if ($('#share-copy')) $('#share-copy').onclick = () => copyText(shareUrl(), '#share-link');
  if ($('#share-send')) $('#share-send').onclick = sendShareLink;
  if ($('#share-rename')) $('#share-rename').onsubmit = async (e) => {
    e.preventDefault();
    $('#share-name').blur();
    state.share = { ...state.share, name: $('#share-name').value.trim().slice(0, 30) };
    save();
    try { await runShare({ quiet: false }); toast('이름을 바꿨어요'); } catch (err) { /* */ }
    paint();
  };
  if ($('#share-stop')) $('#share-stop').onclick = async () => {
    if (!(await ask('링크를 끌까요? 링크를 받은 친구도 더 이상 내 책장을 볼 수 없어요.', '끄기'))) return;
    await stopShare(); paint();
  };
}

// 친구가 링크를 열었을 때: 그 사람의 홈 화면을 보기 전용으로
const sharedCache = {};
// 링크로 받은 책은 남이 만든 것이라 하나하나 모양을 확인하고 쓴다
function cleanSharedBook(b) {
  const str = (v, n = 200) => (typeof v === 'string' ? v.slice(0, n) : '');
  const date = (v) => (/^(\d{4}(-\d{2}(-\d{2})?)?|\?)?$/.test(str(v)) ? str(v) : '');
  const book = {
    id: str(b?.id, 80), title: str(b?.title) || '(제목 없음)', author: str(b?.author),
    status: STATUS_LABEL[b?.status] ? b.status : 'want',
    startDate: date(b?.startDate), endDate: date(b?.endDate), createdAt: dateKind(b?.createdAt) === 'day' ? b.createdAt : '',
    cover: typeof b?.cover === 'string' && safeUrl(b.cover) ? b.cover : null,
    tint: str(b?.tint, 7), coverStyle: str(b?.coverStyle, 10), rating: Math.max(0, Math.min(5, Math.round(+b?.rating) || 0)),
    memos: [],
  };
  book.last = dateKind(b?.last) === 'day' ? b.last : (approxDate(book.startDate) || book.createdAt || '0000-00-00');
  return /^\w+$/.test(book.id) ? book : null;
}
async function loadShared(id) {
  const raw = await callShare('GET', id);
  const data = {
    name: typeof raw.name === 'string' ? raw.name.slice(0, 30) : '', bg: raw.bg, updatedAt: raw.updatedAt,
    books: (Array.isArray(raw.books) ? raw.books : []).map(cleanSharedBook).filter(Boolean),
  };
  sharedCache[id] = data;
  return data;
}
function sharedBg(data) {
  const v = BG_PRESETS.some((p) => p.id === data?.bg) ? data.bg : (state.backgrounds.home || DEFAULT_BG.home);
  const url = state.customBgs[v] || `bg/${v}${wideQuery.matches ? '-wide' : ''}.jpg`;
  $('#bg').style.backgroundImage = `url('${url}')`;
}
function sharedTitle(data) {
  return data.name ? `${esc(data.name)}의 책장` : '친구의 책장';
}
function viewShared(m, app) {
  const id = m[1];
  const paint = (data) => {
    if (location.hash.slice(1) !== 's-' + id) return; // 그새 다른 화면으로 갔다
    sharedBg(data);
    const sec = homeSections(data.books, { href: (b) => `#s-${id}-${b.id}`, shared: true });
    app.innerHTML = `
      ${topbar({ title: sharedTitle(data), sub: `읽는 중 ${sec.reading}권 · 올해 완독 ${sec.doneThisYear}권`,
        right: `<button class="btn small light" onclick="go('home')">내 기록</button>` })}
      <div class="panel sample-note"><div>${data.name ? esc(data.name) + '님이' : '친구가'} 보여 준 책장이에요. 구경만 할 수 있어요.</div></div>
      ${sec.html}`;
  };
  const fail = (err) => {
    if (location.hash.slice(1) !== 's-' + id) return;
    app.innerHTML = `${topbar({ title: '친구의 책장', right: `<button class="btn small light" onclick="go('home')">내 기록</button>` })}
      <div class="panel empty">${err.status === 404 ? '링크가 꺼졌거나 없는 책장이에요.' : esc(err.message)}</div>`;
  };
  const cached = sharedCache[id];
  if (cached) paint(cached);
  else {
    sharedBg(null);
    app.innerHTML = `${topbar({ title: '친구의 책장' })}<div class="panel empty">책장을 불러오는 중이에요…</div>`;
  }
  if (!SERVER) return fail(new Error('이 앱은 서버 없이 설정돼 있어서 열 수 없어요'));
  loadShared(id).then((data) => { if (!cached || cached.updatedAt !== data.updatedAt) paint(data); })
    .catch((err) => { if (!cached) fail(err); });
}
async function viewSharedBook(m, app) {
  const [, id, bookId] = m;
  let data = sharedCache[id];
  if (!data) {
    app.innerHTML = `${topbar({ backTo: 's-' + id })}<div class="panel empty">불러오는 중이에요…</div>`;
    try { data = await loadShared(id); } catch (e) { return go('s-' + id, true); }
    if (location.hash.slice(1) !== `s-${id}-${bookId}`) return;
  }
  const b = data.books.find((x) => x.id === bookId);
  if (!b) return go('s-' + id, true);
  sharedBg(data);
  const span = b.status === 'done' && dateKind(b.startDate) === 'day' && dateKind(b.endDate) === 'day'
    ? (daysBetween(b.startDate, b.endDate) + 1) + '일' : '';
  app.innerHTML = `
    ${topbar({ backTo: 's-' + id, title: '', sub: sharedTitle(data) })}
    <div class="panel">
      <div class="detail-head">
        ${coverHTML(b, 'lg')}
        <div>
          <h1>${esc(b.title)}</h1>
          <div class="author">${esc(b.author)}</div>
          <span class="status-chip status-${esc(b.status)}">${STATUS_LABEL[b.status] || ''}</span>
          ${b.status === 'done' && b.rating ? `<div class="stars-mini" style="font-size:16px;margin-top:8px">${stars(b.rating)}</div>` : ''}
        </div>
      </div>
      <div class="dates${span ? '' : ' two'}">
        <div><div class="k">시작한 날</div><div class="v">${fmtBookDate(b.startDate, true)}</div></div>
        <div><div class="k">다 읽은 날</div><div class="v">${fmtBookDate(b.endDate, true)}</div></div>
        ${span ? `<div><div class="k">다 읽는 데</div><div class="v">${span}</div></div>` : ''}
      </div>
    </div>`;
}

// ---------------------------------------------------------------- settings
function kakaoPanelHTML() {
  return `<div class="section-title">책 검색</div>
      <div class="panel">
        <div style="font-size:14px;margin-bottom:12px">책을 등록할 때 제목을 다 치지 않고 <b>검색해서 고를 수</b> 있어요. 카카오에서 받은 <b>REST API 키</b>를 넣어 주세요.</div>
        <div class="search-row">
          <input class="input" id="kakao-key" type="password" autocomplete="off" spellcheck="false" placeholder="REST API 키 붙여넣기" value="${esc(getKakaoKey())}">
          <button class="btn small" id="kakao-save">저장</button>
        </div>
        <div class="hint">${getKakaoKey() ? '키가 저장돼 있어요. ' : ''}키는 이 폰(이 브라우저)에만 저장되고, 백업 파일에는 들어가지 않아요.</div>
      </div>`;
}
function agoText(ms) {
  const m = Math.floor((Date.now() - ms) / 60000);
  if (m < 1) return '방금';
  if (m < 60) return `${m}분 전`;
  if (m < 60 * 24) return `${Math.floor(m / 60)}시간 전`;
  return fmtDate(new Date(ms - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10));
}
function syncStatusText() {
  return syncing ? '연동하는 중…'
    : sync.error ? `연동이 안 됐어요: ${sync.error}`
    : sync.lastSync ? `마지막 연동: ${agoText(sync.lastSync)}` : '아직 연동 전이에요';
}
function syncPanelHTML() {
  if (sync.login === 'kakao') {
    return `<div class="section-title">카카오 로그인</div>
      <div class="panel">
        <div style="font-size:14px;margin-bottom:10px"><b>카카오 계정</b>에 책장이 저장되고 있어요. 크롬 기록이 지워지거나 폰을 바꿔도 카카오로 다시 로그인하면 돌아와요. PC에서도 카카오로 로그인하면 같은 책장이 보여요.</div>
        <div class="hint" style="margin:0 0 12px" id="sync-status">${esc(syncStatusText())}</div>
        <button class="btn" id="sync-now" style="width:100%">연동 새로고침</button>
        <button class="btn light" id="sync-stop" style="width:100%;margin-top:12px">이 기기에서 로그아웃</button>
        <div class="hint">로그아웃해도 이 기기의 책은 그대로 남고, 카카오 계정에 저장된 책장도 그대로예요.</div>
      </div>`;
  }
  const login = loginAvailable ? `<div class="section-title">카카오 로그인</div>
      <div class="panel">
        <div style="font-size:14px;margin-bottom:12px">카카오로 로그인하면 책장이 <b>내 카카오 계정</b>에 저장돼요. 크롬 기록이 지워지거나 폰을 바꿔도 다시 로그인하면 돌아와요.${sync.code ? ' 지금 연동 중인 책장을 그대로 이어서 써요.' : ''}</div>
        ${kakaoButton('', '카카오로 로그인')}
      </div>` : '';
  if (!sync.code) {
    return login + `<div class="section-title">PC·다른 기기와 연동</div>
      <div class="panel">
        <div style="font-size:14px;margin-bottom:12px">폰과 PC에서 <b>같은 책장</b>을 쓸 수 있어요. 한 기기에서 <b>연동 코드</b>를 만들고, 다른 기기에서 그 코드를 넣으면 돼요.</div>
        <button class="btn" id="sync-new" style="width:100%">연동 코드 만들기</button>
        <div class="hint" style="margin:16px 0 8px">이미 다른 기기에서 코드를 만들었다면</div>
        <form class="search-row" id="sync-join">
          <input class="input" id="sync-code" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="PB-XXXX-XXXX-XXXX-XXXX">
          <button class="btn small" type="submit">연결</button>
        </form>
      </div>`;
  }
  return login + `<div class="section-title">PC·다른 기기와 연동</div>
    <div class="panel">
      <div style="font-size:14px;margin-bottom:10px">연동 중이에요. 다른 기기의 <b>설정 → PC·다른 기기와 연동</b>에서 아래 코드를 넣으면 같은 책장이 보여요.</div>
      <div class="sync-code" id="sync-code-show">${esc(sync.code)}</div>
      <div class="hint" style="margin:8px 0 12px" id="sync-status">${esc(syncStatusText())}</div>
      <div class="actions" style="margin-top:0">
        <button class="btn light" id="sync-copy">코드 복사</button>
        <button class="btn" id="sync-now">연동 새로고침</button>
      </div>
      <div class="hint">이 코드가 곧 열쇠예요. <b>내 기기에만</b> 넣고 다른 사람에게는 알려 주지 마세요.</div>
      <button class="btn light" id="sync-stop" style="width:100%;margin-top:12px">이 기기 연동 끊기</button>
    </div>`;
}
function bindSyncPanel(paint) {
  if (!SERVER) return;
  const btn = $('#sync-new');
  if (btn) btn.onclick = async () => {
    btn.disabled = true;
    await startSyncNew();
  };
  const join = $('#sync-join');
  if (join) join.onsubmit = async (e) => {
    e.preventDefault();
    $('#sync-code').blur();
    await joinSync($('#sync-code').value);
  };
  const copy = $('#sync-copy');
  if (copy) copy.onclick = async () => {
    try { await navigator.clipboard.writeText(sync.code); toast('코드를 복사했어요'); }
    catch (e) {
      const r = document.createRange(); r.selectNodeContents($('#sync-code-show'));
      getSelection().removeAllRanges(); getSelection().addRange(r);
      toast('코드를 길게 눌러 복사해 주세요');
    }
  };
  const now = $('#sync-now');
  if (now) now.onclick = async () => {
    now.disabled = true; now.textContent = '연동하는 중…';
    try { await runSync({ quiet: false }); toast('최신 기록으로 맞췄어요'); } catch (e) { /* */ }
    paint();
  };
  const stop = $('#sync-stop');
  if (stop) stop.onclick = async () => {
    if (sync.login) {
      if (!(await ask('이 기기에서 로그아웃할까요? 이 기기의 책은 그대로 남고, 앞으로 바뀌는 건 카카오 계정에 저장되지 않아요.', '로그아웃'))) return;
      stopSync(); toast('로그아웃했어요'); return paint();
    }
    if (!(await ask('이 기기의 연동을 끊을까요? 이 기기의 책은 그대로 남고, 앞으로 바뀌는 건 다른 기기와 주고받지 않아요.', '끊기'))) return;
    stopSync(); toast('연동을 끊었어요'); paint();
  };
}

function viewSettings(_, app) {
  let screen = viewSettings.screen || 'home';
  setBackground(screen);

  const paint = () => {
    setBackground(screen);
    const cur = state.backgrounds[screen];
    const customs = Object.entries(state.customBgs);
    app.innerHTML = `
      ${topbar({ backTo: 'home', title: '설정' })}
      <div class="section-title">화면별 배경</div>
      <div class="panel">
        <div class="seg screen-tabs" id="tabs">${SCREENS.map((s) => `<button data-v="${s.id}" class="${s.id === screen ? 'on' : ''}">${s.name}</button>`).join('')}</div>
        <div class="bg-grid" id="grid">
          ${BG_PRESETS.map((p) => `<button class="bg-swatch ${cur === p.id ? 'on' : ''}" data-v="${p.id}" style="background-image:url('bg/${p.id}.jpg')"><span class="lbl">${p.name}</span></button>`).join('')}
          ${customs.map(([k, url], i) => `<button class="bg-swatch ${cur === k ? 'on' : ''}" data-v="${k}" style="background-image:url('${url}')"><span class="lbl">내 사진 ${i + 1}</span></button>`).join('')}
          <label class="bg-swatch upload" aria-label="내 사진 추가">+<input type="file" accept="image/*" id="bg-up" hidden></label>
        </div>
        <div class="hint">내 사진을 꾹 누르면 지울 수 있어요. 글씨가 잘 보이도록 화면 위에 반투명 종이가 덮여요.</div>
      </div>

      ${SERVER ? syncPanelHTML() : kakaoPanelHTML()}
      ${SERVER ? sharePanelHTML() : ''}

      <div class="section-title">기록 지키기</div>
      <div class="panel">
        <div style="font-size:14px;margin-bottom:12px">${sync.code ? '연동 중이라 기록이 서버에도 보관돼요. 그래도 만일을 위해 가끔' : '기록은 이 폰 안에만 저장돼요.'} <b>백업하기</b>를 누르면 공유 창이 열려요. 구글 드라이브나 카카오톡 ‘나에게’로 보내 두세요.</div>
        <div class="hint" style="margin:-4px 0 12px">마지막 백업: ${state.lastBackup ? `${fmtDate(state.lastBackup)} (${relDays(state.lastBackup)})` : '아직 없어요'}</div>
        <div class="actions" style="margin-top:0">
          <button class="btn" id="export">백업하기</button>
          <label class="btn light" style="text-align:center">백업 불러오기<input type="file" accept=".txt,.json,text/plain,application/json" id="import" hidden></label>
        </div>
        <div class="hint">불러올 때는 드라이브 등에 보관한 백업 파일을 고르면 돼요.</div>
      </div>

      <div class="section-title">처음으로</div>
      <div class="panel">
        <div style="font-size:14px;margin-bottom:12px">책과 기록, 배경 설정을 모두 지우고 처음 상태로 돌아가요.</div>
        <button class="btn danger" id="wipe" style="width:100%">모든 기록 지우기</button>
      </div>
      <div class="hint" style="text-align:center">Project Book · v0.7</div>`;

    $('#tabs').onclick = (e) => {
      const v = e.target.closest('button')?.dataset.v;
      if (v) { screen = viewSettings.screen = v; paint(); }
    };
    $('#grid').onclick = (e) => {
      const v = e.target.closest('button')?.dataset.v;
      if (v) { state.backgrounds[screen] = v; save(); paint(); }
    };
    let pressTimer;
    $('#grid').addEventListener('pointerdown', (e) => {
      const v = e.target.closest('button')?.dataset.v;
      if (!v || !state.customBgs[v]) return;
      pressTimer = setTimeout(async () => {
        if (!(await ask('이 사진을 배경 목록에서 지울까요?'))) return;
        delete state.customBgs[v];
        for (const k in state.backgrounds) if (state.backgrounds[k] === v) state.backgrounds[k] = DEFAULT_BG[k];
        save(); paint();
      }, 700);
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => $('#grid').addEventListener(ev, () => clearTimeout(pressTimer)));
    $('#bg-up').onchange = async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      const key = 'custom-' + uid();
      state.customBgs[key] = await resizeImage(f, 1080, 0.75);
      state.backgrounds[screen] = key;
      save(); toast('배경으로 설정했어요'); paint();
    };
    $('#export').onclick = async () => { await exportBackup(); paint(); };
    bindSyncPanel(paint);
    bindSharePanel(paint);
    if ($('#kakao-save')) $('#kakao-save').onclick = async () => {
      const key = $('#kakao-key').value.trim();
      if (!key) { setKakaoKey(''); toast('키를 지웠어요'); return paint(); }
      $('#kakao-save').disabled = true;
      try {
        await searchBooks('책', key);
        setKakaoKey(key); toast('확인했어요! 이제 책을 검색할 수 있어요'); paint();
      } catch (err) {
        toast(err.message);
        $('#kakao-save').disabled = false;
      }
    };
    $('#import').onchange = importBackup;
    $('#wipe').onclick = async () => {
      if (!(await ask(sync.code ? '모든 책과 기록을 지울까요? 연동된 다른 기기에서도 지워지고, 되돌릴 수 없어요.'
        : '모든 책과 기록을 지울까요? 되돌릴 수 없어요.'))) return;
      if (state.share) callShare('DELETE', state.share.id, state.share.key).catch(() => {}); // 친구에게 보이던 책장도 끈다
      state = { version: 1, isSample: false, books: [], backgrounds: { ...DEFAULT_BG }, customBgs: {}, share: sync.code ? null : undefined };
      save(); toast('깨끗해졌어요'); go('home', true);
    };
  };
  paint();
}

// 백업: 폰의 공유 창을 띄워 구글 드라이브, 카카오톡 '나에게' 등으로 바로 보관한다.
// 공유를 지원하지 않는 브라우저에서는 다운로드 폴더에 파일로 저장한다.
// (안드로이드 공유는 .json 파일을 받지 않아서 내용은 JSON 그대로, 이름만 .txt 로 만든다)
window.exportBackup = async () => {
  const name = `projectbook-backup-${today()}.txt`;
  const text = JSON.stringify({ ...state, backupDate: today() }, null, 1);
  const file = new File([text], name, { type: 'text/plain' });
  const done = () => {
    state.lastBackup = today(); save();
    if (location.hash.slice(1) === 'home' || !location.hash) render();
  };
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Project Book 백업' });
      done(); toast('백업을 보냈어요');
      return;
    } catch (err) {
      if (err.name === 'AbortError') return toast('백업을 그만뒀어요');
      console.warn('share failed, falling back to download', err);
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  done(); toast('다운로드 폴더에 백업 파일을 저장했어요');
};
async function importBackup(e) {
  const f = e.target.files[0];
  if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (!Array.isArray(data.books)) throw new Error('bad file');
    if (!(await ask(`책 ${data.books.length}권이 든 백업이에요. 지금 기록을 이걸로 바꿀까요?`, '불러오기'))) return;
    state = normalizeBackgrounds({ ...data, isSample: false });
    save(); toast('백업을 불러왔어요'); go('home', true);
  } catch (err) {
    toast('백업 파일을 읽지 못했어요');
  }
}

// ---------------------------------------------------------------- sample data
function sampleData() {
  const b = (o) => ({ id: uid(), createdAt: o.startDate || daysAgo(5), memos: [], review: null, cover: null, endDate: '', ...o });
  const books = [
    b({ title: '코스모스', author: '칼 세이건', status: 'reading', startDate: daysAgo(94), tint: '#4b5a6c', coverStyle: 'frame',
      memos: [
        { id: 'm1', date: daysAgo(90), page: '32', text: '우리는 별의 먼지로 만들어졌다는 말, 이상하게 위로가 된다.' },
        { id: 'm2', date: daysAgo(47), page: '188', text: '알렉산드리아 도서관이 불탄 이야기에서 한참 멈춰 있었다.' },
      ] }),
    b({ title: '노인과 바다', author: '어니스트 헤밍웨이', status: 'reading', startDate: daysAgo(21), tint: COVER_TINTS[2],
      memos: [
        { id: 'm3', date: daysAgo(3), page: '96', text: '“인간은 파멸할 수는 있어도 패배하지는 않아.” 이 문장 앞에서 한참 멈춰 있었다.' },
      ] }),
    b({ title: '사피엔스', author: '유발 하라리', status: 'reading', startDate: daysAgo(160), tint: COVER_TINTS[3], coverStyle: 'band', memos: [
        { id: 'm4', date: daysAgo(70), page: '210', text: '농업혁명은 역사상 최대의 사기였다 — 동의하기 어렵지만 계속 생각난다.' },
      ] }),
    // 읽는 중인 책은 마지막으로 손댄 날 순서로 보인다: 사피엔스(70일 전) 다음 네 번째
    b({ title: '영업은 처음이지', author: '민경호', status: 'reading', startDate: daysAgo(80), tint: COVER_TINTS[6], coverStyle: 'band' }),
    b({ title: '모순', author: '양귀자', status: 'done', startDate: daysAgo(70), endDate: daysAgo(40), tint: COVER_TINTS[4], coverStyle: 'label',
      memos: [{ id: 'm5', date: daysAgo(55), page: '80', text: '인생은 탐구하면서 살아가는 것. 안진진이라는 이름이 좋다.' }],
      review: { rating: 5, date: daysAgo(39), text: '행복과 불행이 한 몸이라는 걸 이렇게 담담하게 보여주는 소설이라니.\n다 읽고 나서 한동안 내 주변 사람들을 다르게 보게 됐다. 몇 년 뒤에 다시 읽고 싶다.' } }),
    b({ title: '데미안', author: '헤르만 헤세', status: 'done', startDate: daysAgo(200), endDate: daysAgo(150), tint: '#7d5450', coverStyle: 'cloth',
      review: { rating: 4, date: daysAgo(150), text: '새는 알에서 나오려고 투쟁한다. 20대에 읽었을 때와 전혀 다르게 읽혔다.' } }),
    b({ title: '불편한 편의점', author: '김호연', status: 'done', startDate: '?', endDate: String(new Date().getFullYear()), createdAt: daysAgo(280), tint: COVER_TINTS[5] }),
    b({ title: '총 균 쇠', author: '재레드 다이아몬드', status: 'paused', startDate: daysAgo(250).slice(0, 7), createdAt: daysAgo(250), tint: COVER_TINTS[6], coverStyle: 'stripe' }),
    b({ title: '물고기는 존재하지 않는다', author: '룰루 밀러', status: 'want', startDate: '', tint: COVER_TINTS[1] }),
    b({ title: '이처럼 사소한 것들', author: '클레어 키건', status: 'want', startDate: '', tint: COVER_TINTS[0] }),
  ];
  return { version: 1, isSample: true, books, backgrounds: { ...DEFAULT_BG }, customBgs: {} };
}

// 예시 책에 진짜 표지를 붙인다: 책 검색으로 찾아서 표지 그림을 폰에 저장 (처음 한 번)
async function fillSampleCovers() {
  if (!state.isSample || !canSearch() || fillSampleCovers.busy) return;
  const todo = state.books.filter((b) => !b.cover);
  if (!todo.length) return;
  fillSampleCovers.busy = true;
  const norm = (t) => String(t).replace(/\s|[()\[\]:·,.-]/g, '');
  let changed = false;
  await Promise.all(todo.map(async (b) => {
    try {
      const items = (await searchBooks(`${b.title} ${b.author}`)).filter((it) => /^https:\/\//.test(it.thumb));
      // 제목이 맞는 책만 쓴다 (검색에 없는 책에 엉뚱한 표지가 붙지 않게)
      const it = items.find((x) => norm(x.title).startsWith(norm(b.title)));
      if (!it) return;
      const cover = await coverFromUrl(it.thumb);
      if (cover && state.isSample && state.books.includes(b)) { b.cover = cover; changed = true; }
    } catch (e) { /* 다음에 다시 */ }
  }));
  fillSampleCovers.busy = false;
  if (changed && state.isSample) {
    save();
    const path = location.hash.slice(1) || 'home';
    if (!/^(add|edit-|memo-|review-)/.test(path)) render();
  }
}

window.startFresh = async () => {
  if (!(await ask('예시 책을 모두 지우고 빈 책장에서 시작할까요?', '시작하기'))) return;
  state = { version: 1, isSample: false, books: [], backgrounds: state.backgrounds, customBgs: state.customBgs };
  save(); toast('빈 책장이 준비됐어요'); render();
};

// ---------------------------------------------------------------- start
window.go = go;
state = load();
// 카카오에서 돌아왔으면 주소에서 표를 바로 지우고 (기록에 남지 않게) 로그인을 마무리한다
const loginBack = location.hash.match(/^#login-([\w.-]+)$/);
if (loginBack) {
  loggingIn = true; // 로그인을 마칠 때까지 맞는 화면을 띄우지 않는다
  let to = 'home';
  try { to = sessionStorage.getItem('pb.loginBack') || 'home'; } catch (e) { /* */ }
  history.replaceState(null, '', '#' + (/^[\w-]+$/.test(to) && !to.startsWith('login') ? to : 'home'));
}
if (!hasSaved()) {
  if (sync.code) {
    // 브라우저 기록 삭제 등으로 이 기기의 책장만 지워지고 연동 코드는 남은 경우:
    // 예시 책을 보여 주지 않고, 서버에서 처음부터 다시 받는다.
    // (그대로 두면 '이미 받은 것'으로 알고 아무것도 받지 않고, 잘못하면 서버의 책을 지우게 된다)
    state = { version: 1, isSample: false, books: [], backgrounds: { ...DEFAULT_BG }, customBgs: {} };
    sync = { ...sync, since: 0, meta: {}, error: '' };
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
    saveSync();
  } else save();
}
render();
if (loginBack) {
  finishLogin(loginBack[1]).finally(() => {
    loggingIn = false;
    if ((location.hash.slice(1) || 'home') === 'home' && needWelcome()) render(); // 로그인을 그만뒀으면 맞는 화면으로
  });
} else scheduleSync(300);
checkLoginAvailable();
scheduleShare(1500);
fillSampleCovers();

// 웹앱: 오프라인에서도 열리게 하고, 브라우저가 기록을 함부로 지우지 않도록 요청
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
try { navigator.storage?.persist?.(); } catch (e) { /* 지원하지 않는 브라우저 */ }
