'use strict';

// The API v2 client: authentication, retries, idempotency and pages around the generated operations.
const crypto = require('node:crypto');
const operations = require('./operations');
const { APIConnectionError, errorFor } = require('./errors');
const { version } = require('../../package.json');

const DEFAULT_BASE_URL = 'https://wbiztool.com/api/v2';
const RETRY_STATUSES = new Set([429, 500, 502, 503, 504]);

/**
 * WbizTool API v2 (https://wbiztool.com/docs/api/v2/).
 *
 *   const { WbizTool } = require('wbiztool-client');
 *   const client = new WbizTool();  // the key from WBIZTOOL_API_KEY, or new WbizTool({ apiKey: 'wbz_live_…' })
 *   const message = await client.sendMessage({ to: { phone: '+919876543210' }, text: 'Your order shipped' });
 *   for await (const failed of client.paginate(client.listMessages, { status: 'failed' })) console.log(failed.id);
 *
 * Every method resolves to the parsed JSON or rejects with an APIError subclass. POST requests carry an
 * Idempotency-Key (yours, or a new one per call, kept across the client's own retries), so a retried send never sends
 * twice. 429 and 5xx answers and network errors are retried `maxRetries` times, waiting Retry-After when sent.
 * `lastRateLimit` holds the last answer's RateLimit-* headers.
 */
class WbizTool {
  constructor({ apiKey, baseUrl = DEFAULT_BASE_URL, timeout = 30000, maxRetries = 2, fetch: fetchImpl } = {}) {
    apiKey = apiKey || process.env.WBIZTOOL_API_KEY;
    if (!apiKey) throw new Error('Pass { apiKey } or set WBIZTOOL_API_KEY (WbizTool → API keys → Create a v2 key).');
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.timeout = timeout;
    this.maxRetries = Math.max(0, maxRetries | 0);
    this._fetch = fetchImpl || globalThis.fetch;
    if (!this._fetch) throw new Error('No fetch: use Node 18 or later, or pass { fetch }.');
    this._headers = { Authorization: `Bearer ${apiKey}`, Accept: 'application/json',
      'User-Agent': `wbiztool-client-node/${version}` };
    this.lastRateLimit = {};
  }

  async _request(method, path, options = {}, shape = {}) {
    const { idempotencyKey, ...rest } = options || {};
    const query = new URLSearchParams();
    const body = {};
    for (const [key, value] of Object.entries(rest)) {
      if (value === undefined) continue;
      if ((shape.query || []).includes(key)) {
        if (value !== null) query.append(key, String(value));
      } else {
        body[key] = value;
      }
    }
    const headers = { ...this._headers };
    if (method === 'POST') headers['Idempotency-Key'] = idempotencyKey || crypto.randomUUID();
    let payload;
    if (shape.multipart) {
      payload = new FormData();
      for (const [key, value] of Object.entries(body)) {
        payload.append(key, value instanceof Blob ? value : new Blob([value]), value && value.name ? value.name : key);
      }
    } else if (shape.body) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const url = this.baseUrl + path + (query.toString() ? `?${query}` : '');
    for (let attempt = 0; ; attempt++) {
      let response;
      try {
        response = await this._fetch(url, { method, headers, body: payload, signal: AbortSignal.timeout(this.timeout) });
      } catch (error) {
        if (attempt >= this.maxRetries) throw new APIConnectionError(`${method} ${path}: ${error.message}`);
        await wait(attempt, null);
        continue;
      }
      this.lastRateLimit = {};
      response.headers.forEach((value, key) => {
        if (key.toLowerCase().startsWith('ratelimit')) this.lastRateLimit[key] = value;
      });
      if (RETRY_STATUSES.has(response.status) && attempt < this.maxRetries) {
        await wait(attempt, response.headers.get('retry-after'));
        continue;
      }
      const text = await response.text();
      let parsed = null;
      if (text) {
        try {
          parsed = JSON.parse(text);
        } catch {
          parsed = null;
        }
      }
      if (response.status >= 400) throw errorFor(response.status, parsed, response.headers);
      if (!text) return null;
      if (parsed === null) throw new APIConnectionError(`${method} ${path}: the answer was not JSON (HTTP ${response.status})`);
      return parsed;
    }
  }

  /** Every item of a list method, page after page (it follows next_cursor). */
  async *paginate(listMethod, params = {}) {
    let { cursor, ...rest } = params;
    for (;;) {
      const page = await listMethod.call(this, { ...rest, ...(cursor ? { cursor } : {}) });
      for (const item of page.data || []) yield item;
      cursor = page.next_cursor;
      if (!cursor) return;
    }
  }
}

Object.assign(WbizTool.prototype, operations);

function wait(attempt, retryAfter) {
  let seconds = retryAfter != null && retryAfter !== '' ? Number(retryAfter) : NaN;
  if (!Number.isFinite(seconds)) seconds = Math.min(2 ** attempt, 20) + Math.random();
  return new Promise((done) => setTimeout(done, Math.min(seconds, 60) * 1000));
}

module.exports = { WbizTool, DEFAULT_BASE_URL };
