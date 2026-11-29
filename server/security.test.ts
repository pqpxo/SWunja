import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp, trustProxy } from './main.ts';
import { openDb } from './db.ts';
import { checkSession, createSession, createToken } from './services.ts';

const fresh = async () => {
  const dir = mkdtempSync(join(tmpdir(), 'smj-'));
  return { dir, app: await buildApp(dir) };
};

test('the installer only names a plain host, so nothing can be smuggled into the script', async () => {
  const { app } = await fresh();
  try {
    for (const headers of [{ host: 'evil"; rm -rf ~; echo "x' }, { host: 'ok.lan', 'x-forwarded-host': 'a$(id)b' }, { host: 'a b' }]) {
      const r = await app.inject({ url: '/swjtrack/install', headers });
      assert.equal(r.statusCode, 400, JSON.stringify(headers));
      assert.doesNotMatch(r.body, /rm -rf|\$\(id\)|SERVER=/);
    }
    for (const host of ['server2.lan:7760', '192.168.1.5', '[fd00::1]:7760'])
      assert.match((await app.inject({ url: '/swjtrack/install', headers: { host } })).body, new RegExp(`SERVER="http://${host.replace(/[[\].]/g, '\\$&')}"`));
  } finally { await app.close(); }
});

test('proxy headers are trusted from private addresses only, unless TRUST_PROXY says otherwise', () => {
  assert.match(String(trustProxy('')), /192\.168\.0\.0\/16/);
  assert.equal(trustProxy('true'), true);
  assert.equal(trustProxy('false'), false);
  assert.equal(trustProxy('10.0.0.2'), '10.0.0.2');
});

test('every response carries the security headers', async () => {
  const { app } = await fresh();
  try {
    const r = await app.inject({ url: '/api/health' });
    assert.match(String(r.headers['content-security-policy']), /default-src 'self'.*frame-ancestors 'none'/);
    assert.equal(r.headers['x-content-type-options'], 'nosniff');
    assert.equal(r.headers['x-frame-options'], 'DENY');
  } finally { await app.close(); }
});

test('wrong passwords are slowed down per address, and a good one is refused while locked', async () => {
  const { app } = await fresh();
  try {
    await app.inject({ method: 'POST', url: '/api/auth/setup', payload: { password: 'correct horse' } });
    const login = (password: string, ip = '10.0.0.9') => app.inject({ method: 'POST', url: '/api/auth/login', headers: { 'x-forwarded-for': ip }, payload: { password } });
    for (let i = 0; i < 5; i++) assert.equal((await login('nope')).statusCode, 401);
    const locked = await login('correct horse');
    assert.equal(locked.statusCode, 429);
    assert.match(locked.json().error, /try again in \d+ s/);
    assert.equal((await login('correct horse', '10.0.0.10')).statusCode, 200, 'another address is not affected');
  } finally { await app.close(); }
});

test('a login expires after 90 days unused', () => {
  const db = openDb(join(mkdtempSync(join(tmpdir(), 'smj-')), 'samunja.db'));
  const token = createSession(db);
  assert.ok(checkSession(db, token));
  db.prepare("UPDATE sessions SET last_used='2020-01-01T00:00:00Z'").run();
  assert.equal(checkSession(db, token), false);
  assert.equal((db.prepare('SELECT count(*) n FROM sessions').get() as { n: number }).n, 0, 'and is removed');
});

test('FRAME_ANCESTORS=self lets the same origin frame SWunja (SWSuite), and nothing else', async () => {
  process.env.FRAME_ANCESTORS = 'self';
  const { app } = await fresh();
  try {
    const r = await app.inject({ url: '/api/health' });
    assert.match(String(r.headers['content-security-policy']), /frame-ancestors 'self'$/);
    assert.equal(r.headers['x-frame-options'], 'SAMEORIGIN');
  } finally { delete process.env.FRAME_ANCESTORS; await app.close(); }
});

test('AUTH_DISABLED trusts the proxy for the browser but still checks API tokens', async () => {
  process.env.AUTH_DISABLED = 'true';
  const { dir, app } = await fresh();
  try {
    const status = (await app.inject({ url: '/api/auth/status' })).json();
    assert.deepEqual(status, { setup: true, authed: true, sign_in: false });
    assert.equal((await app.inject({ url: '/api/tasks' })).statusCode, 200);
    for (const authorization of ['Bearer nope', 'Bearer ', 'bearer'])
      assert.equal((await app.inject({ url: '/api/tasks', headers: { authorization } })).statusCode, 401, authorization);
    const { token } = createToken(openDb(join(dir, 'samunja.db')), 'agent');
    assert.equal((await app.inject({ url: '/api/tasks', headers: { authorization: `Bearer ${token}` } })).statusCode, 200);
  } finally { delete process.env.AUTH_DISABLED; await app.close(); }
});

test('without AUTH_DISABLED a browser still has to sign in', async () => {
  const { app } = await fresh();
  try {
    assert.equal((await app.inject({ url: '/api/auth/status' })).json().sign_in, true);
    assert.equal((await app.inject({ url: '/api/tasks' })).statusCode, 401);
  } finally { await app.close(); }
});

test('the installer keeps the proxy path it is served under, and ignores a bad one', async () => {
  const { app } = await fresh();
  try {
    const at = (p: string) => app.inject({ url: '/swjtrack/install', headers: { host: 'suite.lan', 'x-forwarded-prefix': p } });
    assert.match((await at('/swunja')).body, /SERVER="http:\/\/suite\.lan\/swunja"/);
    assert.match((await at('/x"; id; "')).body, /SERVER="http:\/\/suite\.lan"/);
  } finally { await app.close(); }
});
