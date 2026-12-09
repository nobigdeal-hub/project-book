/* Project Book 심부름 서버 (Cloudflare Worker)
 *
 * GET  /search?q=...   카카오 책 검색을 대신 해 준다. 카카오 키는 이 서버에만 있다.
 * POST /sync           연동 코드로 기기 사이의 기록을 주고받는다.
 * GET  /share/:id      친구에게 보여 주는 읽기 전용 책장을 돌려준다 (링크만 있으면 누구나).
 * PUT  /share/:id      공유 책장을 만들거나 고친다 (만든 기기의 열쇠가 있어야).
 * DELETE /share/:id    공유 책장을 지운다 (만든 기기의 열쇠가 있어야).
 * GET  /auth/kakao/start     카카오 로그인 화면으로 보낸다.
 * GET  /auth/kakao/callback  카카오에서 돌아오면 한 번짜리 표를 들려 앱으로 돌려보낸다.
 * POST /auth/claim           표를 내면 그 카카오 계정에 묶인 연동 코드를 돌려준다 (없으면 묶는다).
 *
 * 연동 코드는 서버에 그대로 저장하지 않고, 해시(SHA-256)만 계정 이름으로 쓴다.
 */

const ALLOWED_ORIGINS = [
  'https://nobigdeal-hub.github.io',
  'http://localhost:8765',
];
const MAX_ITEM_BYTES = 1_800_000;      // D1 한 줄 한도(2MB)보다 조금 작게
const MAX_ITEMS_PER_ACCOUNT = 5000;
const MAX_CHANGES_PER_REQUEST = 200;
const PAGE = 300;                     // 한 번에 돌려줄 항목 수 (한 묶음은 최대 200개라 항상 하나 이상 들어감)
const KINDS = new Set(['book', 'settings', 'bg']);
const SHARE_ID = /^[a-z2-9]{20}$/;
const SHARE_KEY = /^[A-Za-z0-9]{32,64}$/;
const MAX_SHARE_BOOK_BYTES = 200_000;  // 표지는 작게 줄여서 올리니 넉넉하다
const MAX_SHARE_BOOKS = 5000;
const MAX_SHARE_BOOKS_PER_REQUEST = 100;

export default {
  async fetch(request, env, ctx) {
    const origin = request.headers.get('Origin') || '';
    const allowed = ALLOWED_ORIGINS.includes(origin);
    const cors = allowed ? {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    } : {};
    const json = (body, status = 200) => new Response(JSON.stringify(body), {
      status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...cors },
    });

    const url = new URL(request.url);
    // 카카오 로그인 화면을 오가는 두 주소는 앱이 아니라 브라우저 이동으로 들어온다
    try {
      if (url.pathname === '/auth/kakao/start' && request.method === 'GET') return await loginStart(url, env);
      if (url.pathname === '/auth/kakao/callback' && request.method === 'GET') return await loginCallback(url, env);
    } catch (err) {
      console.error(err);
      return new Response('로그인 중에 문제가 생겼어요. 앱으로 돌아가 다시 시도해 주세요.', { status: 500, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    }

    if (request.method === 'OPTIONS') return new Response(null, { status: allowed ? 204 : 403, headers: cors });
    // 다른 사이트에서 이 서버를 마음대로 쓰지 못하게
    if (!allowed) return json({ error: 'origin not allowed' }, 403);

    try {
      if (url.pathname === '/search' && request.method === 'GET') return await search(url, env, ctx, json);
      if (url.pathname === '/sync' && request.method === 'POST') return await sync(request, env, json);
      const sm = url.pathname.match(/^\/share\/([^/]+)$/);
      if (sm) {
        const id = sm[1];
        if (!SHARE_ID.test(id)) return json({ error: '링크가 올바르지 않아요' }, 404);
        if (request.method === 'GET') return await shareGet(id, env, json);
        if (request.method === 'PUT') return await sharePut(id, request, env, json);
        if (request.method === 'DELETE') return await shareDelete(id, request, env, json);
      }
      if (url.pathname === '/auth/claim' && request.method === 'POST') return await loginClaim(request, env, json);
      if (url.pathname === '/' ) return json({ ok: true, service: 'project-book', login: loginReady(env) });
      return json({ error: 'not found' }, 404);
    } catch (err) {
      console.error(err);
      return json({ error: 'server error' }, 500);
    }
  },
};

// ------------------------------------------------------------------ 책 검색
async function search(url, env, ctx, json) {
  const q = (url.searchParams.get('q') || '').trim().slice(0, 100);
  if (!q) return json({ documents: [] });
  if (!env.KAKAO_KEY) return json({ error: '검색 키가 서버에 아직 없어요' }, 503);

  // 같은 검색어는 하루 동안 저장해 두고 다시 쓴다 (카카오 사용량 절약)
  const cacheKey = new Request('https://cache.project-book/search?q=' + encodeURIComponent(q.toLowerCase()));
  const cache = caches.default;
  const hit = await cache.match(cacheKey);
  if (hit) return json(await hit.json());

  const base = env.KAKAO_API || 'https://dapi.kakao.com';
  const res = await fetch(`${base}/v3/search/book?size=20&query=${encodeURIComponent(q)}`, {
    headers: { Authorization: 'KakaoAK ' + env.KAKAO_KEY },
  });
  if (!res.ok) return json({ error: `카카오 검색 오류 (${res.status})` }, 502);
  const data = await res.json();
  const documents = (data.documents || []).map((d) => ({
    title: d.title, authors: d.authors, publisher: d.publisher, datetime: d.datetime, thumbnail: d.thumbnail,
  }));
  const body = { documents };
  ctx.waitUntil(cache.put(cacheKey, new Response(JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=86400' },
  })));
  return json(body);
}

// ------------------------------------------------------------------ 기기 연동
async function accountFromCode(code) {
  if (!/^[A-Z0-9-]{16,64}$/.test(code)) return null;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('project-book:' + code));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/* 요청:  { since: 숫자, changes: [{ kind, id, updatedAt, deleted, data }] }
 * 응답:  { rev, more, items: [{ kind, id, updatedAt, deleted, data }] }  ← since 이후 바뀐 것 (more 면 rev 를 since 로 다시 요청)
 * 같은 항목이 양쪽에서 바뀌었으면 updatedAt 이 더 늦은 쪽이 이긴다. */
async function sync(request, env, json) {
  const auth = request.headers.get('Authorization') || '';
  const code = auth.replace(/^Bearer\s+/i, '').trim().toUpperCase();
  const account = await accountFromCode(code);
  if (!account) return json({ error: '연동 코드가 올바르지 않아요' }, 401);

  let body;
  try { body = await request.json(); } catch { return json({ error: 'bad json' }, 400); }
  const since = Number.isFinite(body.since) ? body.since : 0;
  const changes = Array.isArray(body.changes) ? body.changes : [];
  if (changes.length > MAX_CHANGES_PER_REQUEST) return json({ error: 'too many changes' }, 413);

  const db = env.DB;
  await db.prepare('INSERT OR IGNORE INTO accounts (account, rev, created_at) VALUES (?, 0, ?)')
    .bind(account, new Date().toISOString()).run();

  let rev;
  const sentKeys = [];
  if (changes.length) {
    const clean = [];
    for (const c of changes) {
      if (!KINDS.has(c.kind) || typeof c.id !== 'string' || c.id.length > 80) return json({ error: 'bad item' }, 400);
      const data = c.deleted ? null : JSON.stringify(c.data ?? null);
      if (data && data.length > MAX_ITEM_BYTES) return json({ error: '항목이 너무 커요', id: c.id }, 413);
      const updatedAt = Math.floor(Number(c.updatedAt) || 0);
      clean.push({ kind: c.kind, id: c.id, updatedAt, deleted: c.deleted ? 1 : 0, data });
      sentKeys.push(`${c.kind}:${c.id}:${updatedAt}`);
    }
    const count = await db.prepare('SELECT COUNT(*) AS n FROM items WHERE account = ?').bind(account).first('n');
    if (count + clean.length > MAX_ITEMS_PER_ACCOUNT) return json({ error: '기록이 너무 많아요' }, 413);

    rev = await db.prepare('UPDATE accounts SET rev = rev + 1 WHERE account = ? RETURNING rev').bind(account).first('rev');
    const upsert = db.prepare(`INSERT INTO items (account, kind, id, updated_at, deleted, data, rev)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (account, kind, id) DO UPDATE SET
        updated_at = excluded.updated_at, deleted = excluded.deleted, data = excluded.data, rev = excluded.rev
      WHERE excluded.updated_at > items.updated_at`);
    await db.batch(clean.map((c) => upsert.bind(account, c.kind, c.id, c.updatedAt, c.deleted, c.data, rev)));
  } else {
    rev = (await db.prepare('SELECT rev FROM accounts WHERE account = ?').bind(account).first('rev')) || 0;
  }

  // 받을 것이 많으면 나눠서 보낸다 (한 번에 최대 PAGE 개, 같은 rev 묶음은 쪼개지 않음)
  const { results } = await db.prepare(
    'SELECT kind, id, updated_at, deleted, data, rev FROM items WHERE account = ? AND rev > ? ORDER BY rev LIMIT ?'
  ).bind(account, since, PAGE + 1).all();
  let rows = results, more = false, cursor = rev;
  if (results.length > PAGE) {
    const lastRev = results[results.length - 1].rev;
    rows = results.filter((r) => r.rev < lastRev);
    if (!rows.length) rows = results.filter((r) => r.rev === lastRev); // 이론상 없음
    more = true;
    cursor = rows[rows.length - 1].rev;
  }
  // 방금 이 기기가 보낸 것은 되돌려 보내지 않는다
  const sent = new Set(sentKeys);
  const items = rows.filter((r) => !sent.has(`${r.kind}:${r.id}:${r.updated_at}`)).map((r) => ({
    kind: r.kind, id: r.id, updatedAt: r.updated_at, deleted: !!r.deleted, data: r.data ? JSON.parse(r.data) : null,
  }));
  return json({ rev: cursor, more, items });
}

// ------------------------------------------------------------------ 친구에게 보여 주는 책장
async function shareOwner(request) {
  const key = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!SHARE_KEY.test(key)) return null;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('project-book-share:' + key));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function shareGet(id, env, json) {
  const db = env.DB;
  const head = await db.prepare('SELECT name, bg, updated_at FROM shares WHERE id = ?').bind(id).first();
  if (!head) return json({ error: '꺼졌거나 없는 링크예요' }, 404);
  const { results } = await db.prepare('SELECT data FROM share_books WHERE share = ?').bind(id).all();
  const res = json({ name: head.name || '', bg: head.bg || '', updatedAt: head.updated_at, books: results.map((r) => JSON.parse(r.data)) });
  res.headers.set('Cache-Control', 'no-store');
  return res;
}

/* 요청: { name, bg, ids: [지금 책장의 모든 책 id], books: [바뀐 책들] }
 * ids 에 없는 책은 공유 책장에서 뺀다. */
async function sharePut(id, request, env, json) {
  const owner = await shareOwner(request);
  if (!owner) return json({ error: '열쇠가 올바르지 않아요' }, 401);
  let body;
  try { body = await request.json(); } catch { return json({ error: 'bad json' }, 400); }
  const ids = Array.isArray(body.ids) ? body.ids : [];
  const books = Array.isArray(body.books) ? body.books : [];
  if (ids.length > MAX_SHARE_BOOKS) return json({ error: '책이 너무 많아요' }, 413);
  if (books.length > MAX_SHARE_BOOKS_PER_REQUEST) return json({ error: 'too many books' }, 413);
  if (!ids.every((x) => typeof x === 'string' && /^\w{1,80}$/.test(x))) return json({ error: 'bad ids' }, 400);
  const idSet = new Set(ids);
  const rows = [];
  for (const b of books) {
    if (!b || typeof b.id !== 'string' || !idSet.has(b.id)) return json({ error: 'bad book' }, 400);
    const data = JSON.stringify(b);
    if (data.length > MAX_SHARE_BOOK_BYTES) return json({ error: '표지가 너무 커요', id: b.id }, 413);
    rows.push([b.id, data]);
  }
  const name = String(body.name || '').slice(0, 30);
  const bg = /^[a-z]{1,20}$/.test(body.bg || '') ? body.bg : '';

  const db = env.DB;
  const found = await db.prepare('SELECT owner FROM shares WHERE id = ?').bind(id).first('owner');
  if (found && found !== owner) return json({ error: '이 링크를 고칠 수 없어요' }, 403);
  const now = Date.now();
  const stmts = [
    db.prepare(`INSERT INTO shares (id, owner, name, bg, updated_at, created_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET name = excluded.name, bg = excluded.bg, updated_at = excluded.updated_at
      WHERE shares.owner = excluded.owner`).bind(id, owner, name, bg, now, new Date().toISOString()),
    db.prepare('DELETE FROM share_books WHERE share = ? AND id NOT IN (SELECT value FROM json_each(?))').bind(id, JSON.stringify(ids)),
  ];
  const upsert = db.prepare(`INSERT INTO share_books (share, id, data) VALUES (?, ?, ?)
    ON CONFLICT (share, id) DO UPDATE SET data = excluded.data`);
  for (const [bid, data] of rows) stmts.push(upsert.bind(id, bid, data));
  await db.batch(stmts);
  return json({ ok: true, updatedAt: now });
}

async function shareDelete(id, request, env, json) {
  const owner = await shareOwner(request);
  if (!owner) return json({ error: '열쇠가 올바르지 않아요' }, 401);
  const db = env.DB;
  const found = await db.prepare('SELECT owner FROM shares WHERE id = ?').bind(id).first('owner');
  if (!found) return json({ ok: true });
  if (found !== owner) return json({ error: '이 링크를 끌 수 없어요' }, 403);
  await db.batch([
    db.prepare('DELETE FROM share_books WHERE share = ?').bind(id),
    db.prepare('DELETE FROM shares WHERE id = ?').bind(id),
  ]);
  return json({ ok: true });
}

// ------------------------------------------------------------------ 카카오 로그인
// 카카오 계정 하나에 연동 코드 하나를 묶어 둔다. 크롬 기록이 지워지거나 폰을 바꿔도
// 다시 로그인하면 같은 연동 코드를 돌려받아 책장을 되살린다.
// 필요한 서버 비밀값: KAKAO_LOGIN_KEY(로그인용 REST API 키), LOGIN_SECRET(이 서버만 아는 긴 글자)
//                   KAKAO_LOGIN_SECRET(카카오 클라이언트 시크릿, 켜 두었다면)
// LOGIN_SECRET 을 바꾸면 묶어 둔 코드를 못 읽게 되니 절대 바꾸지 않는다.
const TICKET_MS = 5 * 60 * 1000;
const enc = new TextEncoder();
const loginReady = (env) => !!(env.KAKAO_LOGIN_KEY && env.LOGIN_SECRET);
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

async function hmacKey(env) {
  return crypto.subtle.importKey('raw', enc.encode('hmac:' + env.LOGIN_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
}
async function hmac(env, text) {
  return crypto.subtle.sign('HMAC', await hmacKey(env), enc.encode(text));
}
async function aesKey(env) {
  const raw = await crypto.subtle.digest('SHA-256', enc.encode('aes:' + env.LOGIN_SECRET));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function encryptText(env, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(env), enc.encode(text));
  return b64u(iv) + '.' + b64u(ct);
}
async function decryptText(env, s) {
  const [iv, ct] = s.split('.');
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64u(iv) }, await aesKey(env), unb64u(ct));
  return new TextDecoder().decode(pt);
}
function allowedReturn(ret) {
  try {
    const u = new URL(ret);
    return ALLOWED_ORIGINS.includes(u.origin) ? u.origin + u.pathname + u.search : null;
  } catch { return null; }
}
function back(ret, frag) {
  return new Response(null, { status: 302, headers: { Location: ret + '#' + frag, 'Cache-Control': 'no-store' } });
}

// 앱 → 여기 → 카카오 로그인 화면
async function loginStart(url, env) {
  const ret = allowedReturn(url.searchParams.get('return') || '');
  if (!ret) return new Response('잘못된 요청이에요', { status: 400 });
  const nonce = url.searchParams.get('nonce') || '';
  if (!/^[A-Za-z0-9]{16,64}$/.test(nonce)) return new Response('잘못된 요청이에요', { status: 400 });
  if (!loginReady(env)) return back(ret, 'login-fail.notready');
  const body = b64u(enc.encode(JSON.stringify({ r: ret, n: nonce, e: Date.now() + 15 * 60 * 1000 })));
  const state = body + '.' + b64u(await hmac(env, 'state:' + body));
  const auth = new URL((env.KAKAO_AUTH || 'https://kauth.kakao.com') + '/oauth/authorize');
  auth.searchParams.set('client_id', env.KAKAO_LOGIN_KEY);
  auth.searchParams.set('redirect_uri', url.origin + '/auth/kakao/callback');
  auth.searchParams.set('response_type', 'code');
  auth.searchParams.set('state', state);
  return new Response(null, { status: 302, headers: { Location: auth.toString(), 'Cache-Control': 'no-store' } });
}

// 카카오 → 여기 → 앱 (#login-<표>.<nonce>)
async function loginCallback(url, env) {
  if (!loginReady(env)) return new Response('로그인 준비가 아직 안 됐어요', { status: 503 });
  const [body, sig] = (url.searchParams.get('state') || '').split('.');
  if (!body || !sig || sig !== b64u(await hmac(env, 'state:' + body))) return new Response('잘못된 요청이에요', { status: 400 });
  const st = JSON.parse(new TextDecoder().decode(unb64u(body)));
  const ret = allowedReturn(st.r);
  if (!ret || !(st.e > Date.now())) return new Response('로그인 시간이 지났어요. 앱으로 돌아가 다시 시도해 주세요.', { status: 400, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  if (url.searchParams.get('error')) return back(ret, 'login-fail.cancel');
  const code = url.searchParams.get('code');
  if (!code) return back(ret, 'login-fail.kakao');

  // 받은 인가 코드로 토큰을 받고, 토큰으로 카카오 회원번호를 알아낸다
  const form = new URLSearchParams({
    grant_type: 'authorization_code', client_id: env.KAKAO_LOGIN_KEY,
    redirect_uri: url.origin + '/auth/kakao/callback', code,
  });
  if (env.KAKAO_LOGIN_SECRET) form.set('client_secret', env.KAKAO_LOGIN_SECRET);
  const tokRes = await fetch((env.KAKAO_AUTH || 'https://kauth.kakao.com') + '/oauth/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' }, body: form,
  });
  const tok = await tokRes.json().catch(() => ({}));
  if (!tokRes.ok || !tok.access_token) { console.error('kakao token', tokRes.status, tok.error, tok.error_code); return back(ret, 'login-fail.kakao'); }
  const meRes = await fetch((env.KAKAO_USER_API || 'https://kapi.kakao.com') + '/v2/user/me', {
    headers: { Authorization: 'Bearer ' + tok.access_token },
  });
  const me = await meRes.json().catch(() => ({}));
  if (!meRes.ok || !me.id) { console.error('kakao me', meRes.status); return back(ret, 'login-fail.kakao'); }

  const user = hex(await hmac(env, 'kakao:' + me.id));
  const ticket = b64u(crypto.getRandomValues(new Uint8Array(24)));
  const tid = hex(await crypto.subtle.digest('SHA-256', enc.encode(ticket)));
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM login_tickets WHERE expires < ?').bind(now),
    env.DB.prepare('INSERT INTO login_tickets (id, user, expires) VALUES (?, ?, ?)').bind(tid, user, now + TICKET_MS),
  ]);
  return back(ret, 'login-' + ticket + '.' + st.n);
}

function newSyncCode() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const s = [...crypto.getRandomValues(new Uint8Array(16))].map((x) => abc[x % 32]).join('');
  return `PB-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}`;
}

/* 요청: { ticket }  (+ 이 기기가 이미 연동 중이면 Authorization: Bearer <연동 코드>)
 * 응답: { code, linked }  linked: 이번에 처음 이 카카오 계정에 코드를 묶었으면 true */
async function loginClaim(request, env, json) {
  if (!loginReady(env)) return json({ error: '로그인 준비가 아직 안 됐어요' }, 503);
  let body;
  try { body = await request.json(); } catch { return json({ error: 'bad json' }, 400); }
  const ticket = String(body.ticket || '');
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(ticket)) return json({ error: '로그인을 다시 해 주세요' }, 401);
  const tid = hex(await crypto.subtle.digest('SHA-256', enc.encode(ticket)));
  const db = env.DB;
  const row = await db.prepare('DELETE FROM login_tickets WHERE id = ? RETURNING user, expires').bind(tid).first();
  if (!row || row.expires < Date.now()) return json({ error: '로그인 시간이 지났어요. 다시 해 주세요' }, 401);

  const found = await db.prepare('SELECT code_enc FROM logins WHERE user = ?').bind(row.user).first('code_enc');
  if (found) return json({ code: await decryptText(env, found), linked: false });

  // 처음 로그인: 이 기기가 쓰던 연동 코드가 있으면 그걸 묶고, 없으면 새로 만든다
  const mine = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim().toUpperCase();
  const code = (await accountFromCode(mine)) ? mine : newSyncCode();
  await db.prepare('INSERT OR IGNORE INTO logins (user, code_enc, created_at) VALUES (?, ?, ?)')
    .bind(row.user, await encryptText(env, code), new Date().toISOString()).run();
  // 같은 순간 다른 기기에서 먼저 묶었으면 그쪽을 따른다
  const now = await db.prepare('SELECT code_enc FROM logins WHERE user = ?').bind(row.user).first('code_enc');
  const bound = await decryptText(env, now);
  return json({ code: bound, linked: bound === code });
}
