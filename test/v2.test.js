'use strict';
// API v2 client: requests are built as the spec says, answers come back parsed, errors and retries behave.
const test = require('node:test');
const assert = require('node:assert');
const { WbizTool, BadRequestError, AuthenticationError, RateLimitError, APIConnectionError, WebhookVerificationError,
  webhooks } = require('../src');

function fakeFetch(...answers) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    const next = answers.length > 1 ? answers.shift() : answers[0];
    if (next instanceof Error) throw next;
    const [status, body, headers] = next;
    return new Response(body === undefined ? null : JSON.stringify(body), { status, headers: headers || {} });
  };
  fn.calls = calls;
  return fn;
}

const client = (fetch, extra = {}) => new WbizTool({ apiKey: 'wbz_test_key', fetch, maxRetries: 2, ...extra });

test('send builds the request and returns the message', async () => {
  const fetch = fakeFetch([202, { id: 'msg_1', status: 'queued' }, { 'RateLimit-Remaining': '59' }]);
  const c = client(fetch);
  const result = await c.sendMessage({ to: { phone: '+919876500001' }, from: 12, text: 'Hi', idempotencyKey: 'k1' });
  assert.deepStrictEqual(result, { id: 'msg_1', status: 'queued' });
  const { url, init } = fetch.calls[0];
  assert.strictEqual(url, 'https://wbiztool.com/api/v2/messages');
  assert.strictEqual(init.method, 'POST');
  assert.deepStrictEqual(JSON.parse(init.body), { to: { phone: '+919876500001' }, from: 12, text: 'Hi' });
  assert.strictEqual(init.headers.Authorization, 'Bearer wbz_test_key');
  assert.strictEqual(init.headers['Idempotency-Key'], 'k1');
  assert.deepStrictEqual(c.lastRateLimit, { 'ratelimit-remaining': '59' });
});

test('every POST gets an idempotency key, kept across retries', async () => {
  const fetch = fakeFetch([503, undefined], [202, { id: 'msg_2' }]);
  await client(fetch, { maxRetries: 1 }).sendMessage({ to: { phone: '+919876500001' }, text: 'Hi' });
  const keys = fetch.calls.map((c) => c.init.headers['Idempotency-Key']);
  assert.strictEqual(keys.length, 2);
  assert.ok(keys[0]);
  assert.strictEqual(keys[0], keys[1]);
});

test('GETs put filters in the query and carry no idempotency key', async () => {
  const fetch = fakeFetch([200, { data: [], next_cursor: null }]);
  await client(fetch).listMessages({ status: 'failed', number: undefined });
  assert.strictEqual(fetch.calls[0].url, 'https://wbiztool.com/api/v2/messages?status=failed');
  assert.strictEqual(fetch.calls[0].init.headers['Idempotency-Key'], undefined);
  assert.strictEqual(fetch.calls[0].init.body, undefined);
});

test('paths carry the id, escaped', async () => {
  const fetch = fakeFetch([200, { deleted: true }]);
  await client(fetch).deleteOptOut('+91 98765');
  assert.strictEqual(fetch.calls[0].url, 'https://wbiztool.com/api/v2/opt-outs/%2B91%2098765');
  assert.strictEqual(fetch.calls[0].init.method, 'DELETE');
});

test('errors carry the code, field and request id', async () => {
  const fetch = fakeFetch([422, { error: { code: 'invalid_phone', message: 'Not a phone number', field: 'to.phone',
    docs: 'https://wbiztool.com/docs/api/v2/errors/#invalid_phone', request_id: 'req_1' } }]);
  await assert.rejects(client(fetch).sendMessage({ to: { phone: '12' }, text: 'x' }), (e) => {
    assert.ok(e instanceof BadRequestError);
    assert.deepStrictEqual([e.status, e.code, e.field, e.requestId], [422, 'invalid_phone', 'to.phone', 'req_1']);
    return true;
  });
  await assert.rejects(client(fakeFetch([401, { error: { code: 'invalid_key', message: 'No' } }])).getMe(),
    AuthenticationError);
});

test('rate limits retry after Retry-After, then give up with retryAfter', async () => {
  const fetch = fakeFetch([429, { error: { code: 'rate_limited', message: 'Slow down' } }, { 'Retry-After': '0' }]);
  await assert.rejects(client(fetch).getMe(), (e) => e instanceof RateLimitError && e.retryAfter === 0);
  assert.strictEqual(fetch.calls.length, 3);
});

test('network errors become APIConnectionError', async () => {
  await assert.rejects(client(fakeFetch(new TypeError('fetch failed')), { maxRetries: 0 }).getMe(), APIConnectionError);
});

test('paginate follows next_cursor', async () => {
  const fetch = fakeFetch([200, { data: [{ id: 1 }, { id: 2 }], next_cursor: 'c2' }], [200, { data: [{ id: 3 }], next_cursor: null }]);
  const c = client(fetch);
  const ids = [];
  for await (const item of c.paginate(c.listMessages, { status: 'sent' })) ids.push(item.id);
  assert.deepStrictEqual(ids, [1, 2, 3]);
  assert.strictEqual(fetch.calls[1].url, 'https://wbiztool.com/api/v2/messages?status=sent&cursor=c2');
});

test('a key is required', () => {
  const saved = process.env.WBIZTOOL_API_KEY;
  delete process.env.WBIZTOOL_API_KEY;
  try {
    assert.throws(() => new WbizTool({ fetch: fakeFetch([200, {}]) }));
  } finally {
    if (saved !== undefined) process.env.WBIZTOOL_API_KEY = saved;
  }
});

test('webhooks: signed deliveries pass, others are refused', () => {
  const secret = 'whsec_test';
  const body = Buffer.from('{"id":"evt_1","type":"message.sent","data":{"id":"msg_1"}}');
  const now = Math.floor(Date.now() / 1000);
  const headers = (ts = now, key = secret) => ({ 'wbiztool-timestamp': String(ts), 'WbizTool-Signature': webhooks.signature(key, ts, body) });
  assert.strictEqual(webhooks.verify(body, headers(), secret).type, 'message.sent');
  for (const bad of [headers(now, 'other'), headers(now - 3600), {}]) {
    assert.throws(() => webhooks.verify(body, bad, secret), WebhookVerificationError);
  }
  // the server's scheme (app/utils/webhook_signing.signature)
  const crypto = require('node:crypto');
  assert.strictEqual(webhooks.signature('k', 1700000000, '{}'),
    `v1=${crypto.createHmac('sha256', 'k').update('1700000000.{}').digest('hex')}`);
});
