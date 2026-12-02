// 4.17 推演沙盤: built into OCTA (no MiroFish install, no extra API key) — 「/推演」 form → one job with the method
// (material → characters → rounds → report → talk to any character); plain words work too.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { fnSrc, scripts } from './app-source.mjs';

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

const PR = await import(pathToFileURL(join(import.meta.dirname, '..', 'desktop', 'runner', 'prompts.mjs')).href);

test('/推演: a short line in the chat, the whole method for the bot, choices checked', async () => {
  const db = openD1();
  const token = (await call(db, 'POST', 'signup')).data.token;
  const bot = (await call(db, 'POST', 'bots', { token, body: { name: '策略', task: '' } })).data.id;
  assert.equal((await call(db, 'POST', `sim/${bot}`, { token, body: { question: '' } })).status, 400);
  const r = await call(db, 'POST', `sim/${bot}`, { token, body: { question: '平日房價調漲 10%，熟客會怎樣？', seed: '去年平日住房率 62%', agents: 48, rounds: 8, vars: '熟客 9 折' } });
  assert.equal(r.status, 200);
  const msgs = (await call(db, 'GET', 'messages', { token, query: { conv: bot } })).data.msgs;
  assert.equal(msgs.at(-1).text, '🔮 推演：平日房價調漲 10%，熟客會怎樣？（48 個角色 · 8 回合 · 測試：熟客 9 折）');
  const job = db.raw.prepare("SELECT prompt FROM jobs WHERE bot_id=? AND status='pending'").get(bot);
  assert.ok(job.prompt.startsWith('〔推演〕'));
  for (const s of ['建立 48 個角色', '一共 8 回合', '推演_角色.json', '推演_過程.md', '推演報告.md', '去年平日住房率 62%', '熟客 9 折', '跟〇〇聊', '不要對外送出任何訊息']) assert.ok(job.prompt.includes(s), s);
  // 100 virtual personas: each one tested on its own, in batches, summarised in the report
  await call(db, 'POST', `sim/${bot}`, { token, body: { question: '早餐加價 50 元？', agents: 100, rounds: 3 } });
  const j100 = db.raw.prepare("SELECT prompt FROM jobs WHERE bot_id=? AND status='pending' ORDER BY id DESC").get(bot);
  for (const s of ['建立 100 個角色', '全部 100 筆都要有', '推演_實測.csv', '每批 25 個', '100 位虛擬分身實測匯總', '100 人實測的接受比例']) assert.ok(j100.prompt.includes(s), s);
  // odd numbers fall back to the defaults
  await call(db, 'POST', `sim/${bot}`, { token, body: { question: 'x', agents: 999, rounds: 1 } });
  const j2 = db.raw.prepare("SELECT prompt FROM jobs WHERE bot_id=? AND status='pending' ORDER BY id DESC").get(bot);
  assert.ok(j2.prompt.includes('建立 24 個角色') && j2.prompt.includes('一共 5 回合'));
});

test('plain words: 「幫我推演…」 gets the method, 「跟〇〇聊：…」 plays the character; the app', () => {
  assert.equal(PR.simLines({ prompt: '幫我推演房價調漲後熟客會怎麼反應' }).length, 1);
  assert.match(PR.simLines({ prompt: '跟王小姐聊：妳為什麼反對' })[0], /推演_角色\.json/);
  assert.deepEqual(PR.simLines({ prompt: '〔推演〕請幫我做一次' }), [], 'the form already sent the method');
  assert.deepEqual(PR.simLines({ prompt: '整理今天的訂單' }), []);
  assert.match(scripts['composer.js'], /\{k:'sim',t:'\/推演'/);
  assert.match(scripts['composer.js'], /sim:\(\)=>simSheet\(\)/);
  assert.match(scripts['sim.js'], /api\('sim\/'\+cur,'POST'/);
  assert.match(scripts['sim.js'], /\[12,24,48,100\]/);
});
