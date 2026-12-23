// Known issues API for https://foreverwebapps.github.io/bugs/ (Cloudflare Worker + D1).
//
// Public:  GET  /api/issues                approved issues with poll counts
//          POST /api/submit                a visitor's bug report -> pending queue
//          POST /api/vote                  "Is it fixed?" poll vote
// Admin:   GET  /api/admin/issues          everything, including the pending queue
//          POST /api/admin/issues          add an issue (e.g. from Reddit)
//          PATCH /api/admin/issues/:id     edit, approve, reject, merge
//          POST /api/admin/sync            pull new GitHub issues now
// Cron:    every 15 minutes, new GitHub issues on the port repos go into the pending queue.
//
// Nothing reaches the public list until it is approved on the admin page.

const REPOS = [
  { repo: 'ForeverWebApps/s1f-web', game: 's1f' },
  { repo: 'ForeverWebApps/s2a-web', game: 's2a' },
  { repo: 'ForeverWebApps/foreverwebapps.github.io', game: 'both' },
];
const GAMES = ['s1f', 's2a', 'both'];
const STATUSES = ['open', 'investigating', 'fix-testing', 'fixed', 'wontfix'];
const STATES = ['pending', 'approved', 'rejected', 'merged'];
const SOURCES = ['github', 'reddit', 'site'];
const POLL_STATUSES = ['fix-testing', 'fixed'];

const LIMITS = {
  submit: { max: 5, windowSec: 3600 },
  vote: { max: 60, windowSec: 3600 },
};

// ---------------------------------------------------------------------------------------------
// Helpers

function now() { return new Date().toISOString(); }

function clip(value, max) {
  return String(value == null ? '' : value).replace(/\u0000/g, '').trim().slice(0, max);
}

async function sha256(text) {
  const data = new TextEncoder().encode(text);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function timingSafeEqual(a, b) {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] || 0) ^ (y[i] || 0);
  return diff === 0;
}

function allowedOrigin(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowed = (env.ALLOWED_ORIGINS || 'https://foreverwebapps.github.io').split(',').map((s) => s.trim());
  return allowed.includes(origin) ? origin : null;
}

function cors(request, env) {
  const origin = allowedOrigin(request, env);
  const headers = {
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  if (origin) headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}

function json(request, env, body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...cors(request, env), ...extra },
  });
}

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function readJson(request) {
  const len = Number(request.headers.get('Content-Length') || 0);
  if (len > 32 * 1024) throw new HttpError(413, 'Too large.');
  try {
    const text = await request.text();
    if (text.length > 32 * 1024) throw new Error();
    return JSON.parse(text || '{}');
  } catch (e) {
    throw new HttpError(400, 'Invalid JSON.');
  }
}

// Daily-rotating salted hash of the caller's IP, only used as a rate-limit key
async function clientKey(request, env) {
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  const day = new Date().toISOString().slice(0, 10);
  return (await sha256(`${env.HASH_SALT || 'foreverwebapps'}:${day}:${ip}`)).slice(0, 32);
}

async function rateLimit(request, env, kind) {
  const { max, windowSec } = LIMITS[kind];
  const key = `${kind}:${await clientKey(request, env)}`;
  const t = Math.floor(Date.now() / 1000);
  const row = await env.DB.prepare('SELECT count, reset_at FROM limits WHERE key = ?').bind(key).first();
  if (!row || row.reset_at <= t) {
    await env.DB.prepare('INSERT OR REPLACE INTO limits (key, count, reset_at) VALUES (?, 1, ?)').bind(key, t + windowSec).run();
    return;
  }
  if (row.count >= max) throw new HttpError(429, 'Too many requests. Please try again later.');
  await env.DB.prepare('UPDATE limits SET count = count + 1 WHERE key = ?').bind(key).run();
}

async function verifyTurnstile(request, env, token) {
  if (!env.TURNSTILE_SECRET) return; // spam check not configured
  if (!token) throw new HttpError(400, 'Please complete the spam check.');
  const form = new FormData();
  form.append('secret', env.TURNSTILE_SECRET);
  form.append('response', token);
  const ip = request.headers.get('CF-Connecting-IP');
  if (ip) form.append('remoteip', ip);
  const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form });
  const out = await r.json().catch(() => ({}));
  if (!out.success) throw new HttpError(400, 'The spam check failed. Please try again.');
}

function requireAdmin(request, env) {
  const auth = request.headers.get('Authorization') || '';
  const key = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!env.ADMIN_KEY || env.ADMIN_KEY.length < 16) throw new HttpError(503, 'Admin key is not set up.');
  if (!key || !timingSafeEqual(key, env.ADMIN_KEY)) throw new HttpError(401, 'Wrong admin key.');
}

function parseReporters(text) {
  try {
    const list = JSON.parse(text || '[]');
    return Array.isArray(list) ? list : [];
  } catch (e) {
    return [];
  }
}

function cleanReporters(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 20).map((r) => ({
    name: clip(r && r.name, 60).replace(/^[@]|^u\//i, ''),
    source: SOURCES.includes(r && r.source) ? r.source : 'site',
    url: /^https:\/\//.test((r && r.url) || '') ? clip(r.url, 300) : '',
  }));
}

async function voteCounts(env) {
  const { results } = await env.DB.prepare(
    'SELECT issue_id, SUM(vote = 1) AS fixed, SUM(vote = -1) AS broken FROM votes GROUP BY issue_id'
  ).all();
  const map = {};
  for (const r of results) map[r.issue_id] = { fixed: r.fixed || 0, broken: r.broken || 0 };
  return map;
}

function publicIssue(row, counts) {
  return {
    id: row.id,
    title: row.title,
    summary: row.summary,
    game: row.game,
    status: row.status,
    fixedIn: row.fixed_in,
    device: row.device,
    steps: row.steps,
    reporters: parseReporters(row.reporters),
    sourceUrl: row.source_url,
    poll: POLL_STATUSES.includes(row.status),
    votes: counts[row.id] || { fixed: 0, broken: 0 },
    updatedAt: row.updated_at,
  };
}

function adminIssue(row, counts) {
  return {
    ...publicIssue(row, counts),
    state: row.state,
    sourceRef: row.source_ref,
    mergedInto: row.merged_into,
    adminNote: row.admin_note,
    createdAt: row.created_at,
    approvedAt: row.approved_at,
  };
}

// ---------------------------------------------------------------------------------------------
// GitHub -> pending queue

async function syncGitHub(env) {
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'foreverwebapps-bug-tracker' };
  if (env.GITHUB_TOKEN) headers.Authorization = `Bearer ${env.GITHUB_TOKEN}`;
  let added = 0;
  const errors = [];
  for (const { repo, game } of REPOS) {
    const r = await fetch(`https://api.github.com/repos/${repo}/issues?state=all&per_page=100&sort=created&direction=desc`, { headers });
    if (!r.ok) { errors.push(`${repo}: HTTP ${r.status}`); continue; }
    const items = await r.json();
    for (const it of items) {
      if (it.pull_request) continue; // code pull requests aren't bug reports
      const ref = `github:${repo}#${it.number}`;
      const t = now();
      const reporters = JSON.stringify([{ name: it.user.login, source: 'github', url: it.user.html_url }]);
      const res = await env.DB.prepare(
        `INSERT OR IGNORE INTO issues (state, title, summary, game, status, reporters, source_ref, source_url, created_at, updated_at)
         VALUES ('pending', ?, ?, ?, 'open', ?, ?, ?, ?, ?)`
      ).bind(clip(it.title, 160), clip(it.body, 4000), game, reporters, ref, it.html_url, t, t).run();
      added += res.meta.changes || 0;
    }
  }
  return { added, errors };
}

// ---------------------------------------------------------------------------------------------
// Routes

async function listPublic(request, env) {
  const { results } = await env.DB.prepare("SELECT * FROM issues WHERE state = 'approved' ORDER BY updated_at DESC").all();
  const counts = await voteCounts(env);
  return json(request, env, { issues: results.map((r) => publicIssue(r, counts)) }, 200, { 'Cache-Control': 'public, max-age=30' });
}

async function submit(request, env) {
  const body = await readJson(request);
  await rateLimit(request, env, 'submit');
  await verifyTurnstile(request, env, body.turnstileToken);
  if (body.website) return json(request, env, { ok: true }); // honeypot field: pretend it worked
  const description = clip(body.description, 4000);
  if (description.length < 10) throw new HttpError(400, 'Please describe the problem.');
  const game = GAMES.includes(body.game) ? body.game : 'both';
  const firstLine = description.split('\n')[0];
  const title = firstLine.length > 100 ? firstLine.slice(0, 97) + '…' : firstLine;
  const name = clip(body.name, 40).replace(/^@|^u\//i, '') || 'Anonymous';
  const reporters = JSON.stringify([{ name, source: 'site', url: '' }]);
  const t = now();
  await env.DB.prepare(
    `INSERT INTO issues (state, title, summary, game, status, device, steps, reporters, created_at, updated_at)
     VALUES ('pending', ?, ?, ?, 'open', ?, ?, ?, ?, ?)`
  ).bind(title, description, game, clip(body.device, 200), clip(body.steps, 4000), reporters, t, t).run();
  return json(request, env, { ok: true });
}

async function vote(request, env) {
  const body = await readJson(request);
  await rateLimit(request, env, 'vote');
  const id = Number(body.issueId);
  const device = clip(body.device, 80);
  if (!Number.isInteger(id) || device.length < 16) throw new HttpError(400, 'Bad vote.');
  const row = await env.DB.prepare('SELECT status, state FROM issues WHERE id = ?').bind(id).first();
  if (!row || row.state !== 'approved' || !POLL_STATUSES.includes(row.status)) throw new HttpError(404, 'This issue has no poll.');
  const voter = await sha256(`${env.HASH_SALT || 'foreverwebapps'}:voter:${device}`);
  if (body.vote === 'fixed' || body.vote === 'broken') {
    await env.DB.prepare('INSERT OR REPLACE INTO votes (issue_id, voter, vote, updated_at) VALUES (?, ?, ?, ?)')
      .bind(id, voter, body.vote === 'fixed' ? 1 : -1, now()).run();
  } else {
    await env.DB.prepare('DELETE FROM votes WHERE issue_id = ? AND voter = ?').bind(id, voter).run();
  }
  const c = await env.DB.prepare('SELECT SUM(vote = 1) AS fixed, SUM(vote = -1) AS broken FROM votes WHERE issue_id = ?').bind(id).first();
  return json(request, env, { votes: { fixed: c.fixed || 0, broken: c.broken || 0 } });
}

async function listAdmin(request, env) {
  const { results } = await env.DB.prepare(
    "SELECT * FROM issues ORDER BY CASE state WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, created_at DESC"
  ).all();
  const counts = await voteCounts(env);
  return json(request, env, { issues: results.map((r) => adminIssue(r, counts)) });
}

function editableFields(body) {
  const f = {};
  if ('title' in body) {
    f.title = clip(body.title, 160);
    if (!f.title) throw new HttpError(400, 'A title is needed.');
  }
  if ('summary' in body) f.summary = clip(body.summary, 4000);
  if ('game' in body) { if (!GAMES.includes(body.game)) throw new HttpError(400, 'Bad game.'); f.game = body.game; }
  if ('status' in body) { if (!STATUSES.includes(body.status)) throw new HttpError(400, 'Bad status.'); f.status = body.status; }
  if ('fixedIn' in body) f.fixed_in = clip(body.fixedIn, 20);
  if ('device' in body) f.device = clip(body.device, 200);
  if ('steps' in body) f.steps = clip(body.steps, 4000);
  if ('reporters' in body) f.reporters = JSON.stringify(cleanReporters(body.reporters));
  if ('adminNote' in body) f.admin_note = clip(body.adminNote, 2000);
  if ('state' in body) {
    if (!['pending', 'approved', 'rejected'].includes(body.state)) throw new HttpError(400, 'Bad state.');
    f.state = body.state;
  }
  return f;
}

async function createAdmin(request, env) {
  const body = await readJson(request);
  const f = editableFields({ state: 'approved', reporters: [], ...body });
  if (!f.title) throw new HttpError(400, 'A title is needed.');
  const t = now();
  const res = await env.DB.prepare(
    `INSERT INTO issues (state, title, summary, game, status, fixed_in, device, steps, reporters, admin_note, created_at, updated_at, approved_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(f.state, f.title, f.summary || '', f.game || 'both', f.status || 'open', f.fixed_in || '', f.device || '', f.steps || '',
    f.reporters, f.admin_note || '', t, t, f.state === 'approved' ? t : null).run();
  return json(request, env, { ok: true, id: res.meta.last_row_id });
}

async function updateAdmin(request, env, id) {
  const body = await readJson(request);
  const row = await env.DB.prepare('SELECT * FROM issues WHERE id = ?').bind(id).first();
  if (!row) throw new HttpError(404, 'No such issue.');

  if (body.mergeInto != null) {
    const target = await env.DB.prepare('SELECT * FROM issues WHERE id = ?').bind(Number(body.mergeInto)).first();
    if (!target || target.id === row.id) throw new HttpError(400, 'Pick another issue to merge into.');
    const seen = new Set();
    const merged = [...parseReporters(target.reporters), ...parseReporters(row.reporters)].filter((r) => {
      const k = `${r.source}:${(r.name || '').toLowerCase()}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    const t = now();
    await env.DB.batch([
      env.DB.prepare('UPDATE issues SET reporters = ?, updated_at = ? WHERE id = ?').bind(JSON.stringify(merged), t, target.id),
      env.DB.prepare("UPDATE issues SET state = 'merged', merged_into = ?, updated_at = ? WHERE id = ?").bind(target.id, t, row.id),
    ]);
    return json(request, env, { ok: true });
  }

  const f = editableFields(body);
  if (!Object.keys(f).length) throw new HttpError(400, 'Nothing to change.');
  if (f.state === 'approved' && row.state !== 'approved') f.approved_at = now();
  if (f.state && f.state !== 'merged') f.merged_into = null;
  f.updated_at = now();
  const cols = Object.keys(f);
  await env.DB.prepare(`UPDATE issues SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`)
    .bind(...cols.map((c) => f[c]), id).run();
  return json(request, env, { ok: true });
}

async function route(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  const m = request.method;

  if (m === 'OPTIONS') return new Response(null, { status: 204, headers: cors(request, env) });
  if (m === 'GET' && path === '/api/health') return json(request, env, { ok: true });
  if (m === 'GET' && path === '/api/issues') return listPublic(request, env);

  // Writes only from the site itself (browsers send Origin; this blocks other websites posting through visitors)
  if (m !== 'GET' && !allowedOrigin(request, env)) throw new HttpError(403, 'Not allowed from this site.');

  if (m === 'POST' && path === '/api/submit') return submit(request, env);
  if (m === 'POST' && path === '/api/vote') return vote(request, env);

  if (path.startsWith('/api/admin/')) {
    requireAdmin(request, env);
    if (m === 'GET' && path === '/api/admin/issues') return listAdmin(request, env);
    if (m === 'POST' && path === '/api/admin/issues') return createAdmin(request, env);
    if (m === 'POST' && path === '/api/admin/sync') return json(request, env, await syncGitHub(env));
    const match = /^\/api\/admin\/issues\/(\d+)$/.exec(path);
    if (m === 'PATCH' && match) return updateAdmin(request, env, Number(match[1]));
  }
  throw new HttpError(404, 'Not found.');
}

export default {
  async fetch(request, env) {
    try {
      return await route(request, env);
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) console.error(e);
      return json(request, env, { error: status === 500 ? 'Something went wrong.' : e.message }, status);
    }
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(syncGitHub(env).then((r) => console.log('GitHub sync', JSON.stringify(r))));
  },
};

// Exported for tests
export { STATES };
