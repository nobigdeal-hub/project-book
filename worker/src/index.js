/* Project Book 심부름 서버 (Cloudflare Worker)
 *
 * GET  /search?q=...   카카오 책 검색을 대신 해 준다. 카카오 키는 이 서버에만 있다.
 * POST /sync           연동 코드로 기기 사이의 기록을 주고받는다.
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

export default {
  async fetch(request, env, ctx) {
    const origin = request.headers.get('Origin') || '';
    const allowed = ALLOWED_ORIGINS.includes(origin);
    const cors = allowed ? {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    } : {};
    const json = (body, status = 200) => new Response(JSON.stringify(body), {
      status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...cors },
    });

    if (request.method === 'OPTIONS') return new Response(null, { status: allowed ? 204 : 403, headers: cors });
    // 다른 사이트에서 이 서버를 마음대로 쓰지 못하게
    if (!allowed) return json({ error: 'origin not allowed' }, 403);

    const url = new URL(request.url);
    try {
      if (url.pathname === '/search' && request.method === 'GET') return await search(url, env, ctx, json);
      if (url.pathname === '/sync' && request.method === 'POST') return await sync(request, env, json);
      if (url.pathname === '/' ) return json({ ok: true, service: 'project-book' });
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
