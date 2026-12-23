const assert = require('node:assert/strict');
const test = require('node:test');

const handler = require('../api/cron');
const config = require('../vercel.json');

const SECRET = 'test-cron-secret-0123456789';

async function call(context, { method = 'GET', authorization, env = {}, runs = [], dispatchStatus = 204 } = {}) {
  const originalFetch = global.fetch;
  const originalEnv = { ...process.env };
  context.after(() => {
    global.fetch = originalFetch;
    process.env = originalEnv;
  });
  context.mock.method(console, 'error', () => {});
  process.env = { ...originalEnv, GITHUB_TOKEN: 'dummy-token', CRON_SECRET: SECRET, ...env };

  const dispatches = [];
  global.fetch = async (url, options) => {
    if (options.method === 'POST') {
      dispatches.push({ url, body: JSON.parse(options.body) });
      return { status: dispatchStatus };
    }
    return { ok: true, json: async () => ({ workflow_runs: runs }) };
  };

  const result = { dispatches };
  const response = {
    setHeader() {},
    status(code) {
      result.status = code;
      return this;
    },
    json(body) {
      result.body = body;
    },
  };
  await handler({ method, headers: { authorization } }, response);
  return result;
}

test('正しい秘密値なら更新を1回だけ起動する', async (context) => {
  const result = await call(context, { authorization: `Bearer ${SECRET}` });
  assert.equal(result.status, 202);
  assert.equal(result.dispatches.length, 1);
  assert.match(result.dispatches[0].url, /manual-update\.yml\/dispatches$/);
  assert.deepEqual(result.dispatches[0].body, { ref: 'main' });
});

test('秘密値がない・違う場合は起動しない', async (context) => {
  for (const authorization of [undefined, '', SECRET, 'Bearer wrong', 'Bearer undefined']) {
    const result = await call(context, { authorization });
    assert.equal(result.status, 401);
    assert.equal(result.dispatches.length, 0);
  }
});

test('CRON_SECRETが未設定なら起動しない', async (context) => {
  const result = await call(context, { authorization: 'Bearer ', env: { CRON_SECRET: '' } });
  assert.equal(result.status, 503);
  assert.equal(result.dispatches.length, 0);
});

test('更新中なら重ねて起動しない', async (context) => {
  const result = await call(context, {
    authorization: `Bearer ${SECRET}`,
    runs: [{ status: 'in_progress', created_at: new Date().toISOString() }],
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.started, false);
  assert.equal(result.dispatches.length, 0);
});

test('GitHubが拒否したら失敗として返す', async (context) => {
  const result = await call(context, { authorization: `Bearer ${SECRET}`, dispatchStatus: 401 });
  assert.equal(result.status, 502);
  assert.equal(result.body.ok, false);
});

test('GET以外は受け付けない', async (context) => {
  const result = await call(context, { method: 'POST', authorization: `Bearer ${SECRET}` });
  assert.equal(result.status, 405);
  assert.equal(result.dispatches.length, 0);
});

test('Vercel Cronは無料枠で使える1日1回の設定である', () => {
  assert.equal(config.crons.length, 1);
  assert.equal(config.crons[0].path, '/api/cron');
  assert.match(config.crons[0].schedule, /^\d+ \d+ \* \* \*$/);
});
