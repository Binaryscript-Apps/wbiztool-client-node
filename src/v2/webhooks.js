'use strict';

// Checking WbizTool's webhook signatures (https://wbiztool.com/docs/api/v2/ → Webhooks).
//
// Each delivery carries `WbizTool-Timestamp: <unix seconds>` and `WbizTool-Signature: v1=<hex>`, the HMAC-SHA256 of
// "<timestamp>.<raw body>" with the endpoint's secret. Check the raw body (before JSON parsing) and refuse old ones:
//
//   const { webhooks } = require('wbiztool-client');
//   app.post('/hooks', express.raw({ type: 'application/json' }), (req, res) => {
//     const event = webhooks.verify(req.body, req.headers, process.env.WBIZTOOL_WEBHOOK_SECRET);  // throws if not ours
//   });
const crypto = require('node:crypto');
const { WbizToolError } = require('./errors');

const DEFAULT_TOLERANCE = 300; // seconds, as WbizTool advises

class WebhookVerificationError extends WbizToolError {}

function signature(secret, timestamp, body) {
  const raw = Buffer.isBuffer(body) ? body : Buffer.from(String(body));
  const message = Buffer.concat([Buffer.from(`${timestamp}.`), raw]);
  return `v1=${crypto.createHmac('sha256', secret).update(message).digest('hex')}`;
}

function header(headers, name) {
  if (headers && typeof headers.get === 'function') return headers.get(name);
  const wanted = name.toLowerCase();
  for (const [key, value] of Object.entries(headers || {})) {
    if (key.toLowerCase() === wanted) return Array.isArray(value) ? value[0] : value;
  }
  return null;
}

function same(a, b) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** The event ({id, type, created_at, data}) when `body` is signed with `secret` and recent; else throws. */
function verify(body, headers, secret, { tolerance = DEFAULT_TOLERANCE, now = Date.now() / 1000 } = {}) {
  const timestamp = header(headers, 'WbizTool-Timestamp');
  const given = header(headers, 'WbizTool-Signature');
  if (!timestamp || !given) throw new WebhookVerificationError('missing WbizTool-Timestamp or WbizTool-Signature header');
  const age = now - Number(timestamp);
  if (!Number.isFinite(age)) throw new WebhookVerificationError('WbizTool-Timestamp is not a number');
  if (tolerance && Math.abs(age) > tolerance) {
    throw new WebhookVerificationError(`the delivery is ${Math.round(age)} s old (more than ${tolerance} s)`);
  }
  const expected = signature(secret, timestamp, body);
  if (!String(given).split(',').some((part) => same(expected, part.trim()))) {
    throw new WebhookVerificationError('the signature does not match this secret');
  }
  try {
    return JSON.parse(Buffer.isBuffer(body) ? body.toString('utf8') : String(body));
  } catch {
    throw new WebhookVerificationError('the body is not JSON');
  }
}

module.exports = { verify, signature, WebhookVerificationError, DEFAULT_TOLERANCE };
