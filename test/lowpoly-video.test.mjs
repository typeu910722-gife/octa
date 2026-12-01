// 4.17 動畫工作室: built-in skill octa-lowpoly-video (three.js low-poly explainer → MP4) and the template that uses it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';

const { onRequest } = await import(pathToFileURL(join(import.meta.dirname, '..', 'desktop', 'api', 'index.mjs')).href);
const schema = readFileSync(join(import.meta.dirname, '..', 'schema.sql'), 'utf8');
function openD1() {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  const norm = a => a.map(v => (v === undefined ? null : typeof v === 'boolean' ? +v : v));
  class Stmt {
    constructor(sql) { this.sql = sql; this.args = []; }
    bind(...a) { this.args = norm(a); return this; }
    async first() { return db.prepare(this.sql).get(...this.args) ?? null; }
    async all() { return { results: db.prepare(this.sql).all(...this.args) }; }
    _run() {
      const info = db.prepare(this.sql).run(...this.args);
      return { success: true, meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) } };
    }
    async run() { return this._run(); }
    _exec() { return /^\s*(SELECT|WITH)/i.test(this.sql) ? { results: db.prepare(this.sql).all(...this.args), meta: {} } : { results: [], ...this._run() }; }
  }
  return {
    prepare: sql => new Stmt(sql),
    async batch(stmts) {
      db.exec('BEGIN');
      try { const out = stmts.map(s => s._exec()); db.exec('COMMIT'); return out; }
      catch (e) { try { db.exec('ROLLBACK'); } catch { /* closed */ } throw e; }
    },
    exec: sql => db.exec(sql),
    raw: db
  };
}

let ip = 40, n = 0;
// 4.0: one local user and no accounts. The old sign-up / runner-key steps only make sure that user exists.
async function localLogin(db) {
  await db.prepare("INSERT OR IGNORE INTO users (id,name,pw,created) VALUES ('local','本機','-',?)").bind(Date.now()).run();
  return { status: 200, data: { token: 'local' } };
}
async function call(db, method, path, { token, body, query } = {}) {
  if (path === 'signup' || path === 'runner-token') return localLogin(db);
  const headers = { 'content-type': 'application/json', 'cf-connecting-ip': `198.51.100.${ip++ % 250}` };
  if (token) headers.authorization = 'Bearer ' + token;
  const url = new URL('http://octa.test/api/' + path);
  for (const [k, v] of Object.entries(query || {})) url.searchParams.set(k, v);
  const req = new Request(url, { method, headers, body: method === 'GET' ? undefined : JSON.stringify(body || {}) });
  const res = await onRequest({ request: req, env: { DB: db, TZ_OFFSET_MIN: '480', isLocal: true }, params: { path: path.split('/').filter(Boolean) } });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}


const { LOWPOLY_SKILL } = await import(pathToFileURL(join(import.meta.dirname, '..', 'desktop', 'lib', 'lowpoly-skill.mjs')).href);

test('動畫工作室 template: the bot gets octa-lowpoly-video (only that bot), files include render.mjs', async () => {
  const db = openD1();
  const token = (await call(db, 'POST', 'signup')).data.token;
  await call(db, 'POST', 'bots', { token, body: { name: '助理', task: 'x' } });
  assert.equal((await call(db, 'POST', 'template', { token, body: { name: 'video', lang: 'zh-TW' } })).status, 200);
  const st = (await call(db, 'GET', 'state', { token })).data;
  const anim = st.bots.find(b => b.name === '動畫師');
  assert.ok(anim, 'the 動畫師 bot');
  assert.equal(anim.avatar, '🎬');
  const sk = (await call(db, 'GET', 'skills', { token })).data;
  const row = sk.installed.find(s => s.name === 'octa-lowpoly-video');
  assert.ok(row, 'installed');
  assert.deepEqual(row.bots, [anim.id], 'only for the animator');
  assert.equal(row.src, 'catalog');
  assert.ok(sk.builtin.some(b => b.name === 'octa-lowpoly-video'), 'offered as a built-in skill');
  const f = await call(db, 'GET', 'runner/skill', { token, query: { id: 'octa-lowpoly-video@octa-4.17' } });
  assert.equal(f.status, 200);
  assert.deepEqual(Object.keys(f.data.files).sort(), ['SKILL.md', 'render.mjs']);
  assert.match(f.data.files['SKILL.md'].d, /^---\nname: octa-lowpoly-video\n/);
  // English template too
  assert.equal((await call(db, 'POST', 'template', { token, body: { name: 'video', lang: 'en' } })).status, 200);
});

test('built-in skill to all bots from Settings, and it can be removed', async () => {
  const db = openD1();
  const token = (await call(db, 'POST', 'signup')).data.token;
  await call(db, 'POST', 'bots', { token, body: { name: 'A', task: 'x' } });
  assert.equal((await call(db, 'POST', 'skills/builtin', { token, body: { name: 'nope' } })).status, 400);
  assert.equal((await call(db, 'POST', 'skills/builtin', { token, body: { name: 'octa-lowpoly-video', bots: null } })).status, 200);
  let sk = (await call(db, 'GET', 'skills', { token })).data;
  assert.equal(sk.installed.find(s => s.name === 'octa-lowpoly-video').bots, null, 'all bots');
  assert.equal((await call(db, 'DELETE', 'skills/octa-lowpoly-video', { token })).status, 200);
  sk = (await call(db, 'GET', 'skills', { token })).data;
  assert.ok(!sk.installed.some(s => s.name === 'octa-lowpoly-video'));
});

test('render.mjs: no npm imports; --stills works with a seekable page (when Chrome is here)', async t => {
  const js = LOWPOLY_SKILL.files['render.mjs'];
  for (const m of js.matchAll(/from '([^']+)'/g)) assert.match(m[1], /^node:/, 'only node built-ins');
  const { spawnSync } = await import('node:child_process');
  const { mkdtempSync, writeFileSync, existsSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const chrome = ['google-chrome', 'chromium', 'chromium-browser'].some(n => spawnSync('which', [n]).status === 0);
  if (process.platform === 'win32' || !chrome) return t.skip('no Chrome here');
  const d = mkdtempSync(join(tmpdir(), 'octa-lp-'));
  writeFileSync(join(d, 'render.mjs'), js);
  writeFileSync(join(d, 'f.html'), '<!doctype html><body style="margin:0"><canvas id=c width=270 height=480 style="width:100vw;height:100vh;image-rendering:pixelated"></canvas><script>const g=c.getContext("2d");window.OCTA_FILM={duration:2,seek(t){g.fillStyle="#123";g.fillRect(0,0,270,480);g.fillStyle="#ffd43b";g.fillRect(t*100,200,40,40)}}</script>');
  const r = spawnSync(process.execPath, [join(d, 'render.mjs'), join(d, 'f.html'), join(d, 'chk'), '--stills', '--size', '270x480'], { encoding: 'utf8', timeout: 60000 });
  assert.equal(r.status, 0, r.stderr);
  for (const i of [1, 2, 3, 4]) assert.ok(existsSync(join(d, 'chk-' + i + '.png')));
  const bad = spawnSync(process.execPath, [join(d, 'render.mjs')], { encoding: 'utf8' });
  assert.equal(bad.status, 2, 'usage');
});

test('the template is in the app list and the Settings offer', () => {
  const bots = readFileSync(join(import.meta.dirname, '..', 'app', 'js', 'bots.js'), 'utf8');
  assert.match(bots, /k:'video',n:'動畫工作室'/);
  const ui = readFileSync(join(import.meta.dirname, '..', 'app', 'js', 'skills-ui.js'), 'utf8');
  assert.match(ui, /data-skbuilt/);
});
