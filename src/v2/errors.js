'use strict';

// Errors of the API v2 client. Every API refusal carries the body's {code, message, field, docs, request_id}.

class WbizToolError extends Error {
  constructor(message) {
    super(message);
    this.name = this.constructor.name;
  }
}

/** The request didn't reach WbizTool, or no answer came back (network, timeout), after the retries. */
class APIConnectionError extends WbizToolError {}

/** WbizTool answered with an error: branch on `code` (e.g. "invalid_phone"), not on the message. */
class APIError extends WbizToolError {
  constructor(status, body, headers) {
    const error = (body && typeof body.error === 'object' && body.error) || {};
    const requestId = error.request_id || (headers && headers.get ? headers.get('x-request-id') : null) || null;
    const code = String(error.code || `http_${status}`);
    const message = String(error.message || `HTTP ${status}`);
    super(`${status} ${code}: ${message}${error.field ? ` (field ${error.field})` : ''}${requestId ? ` [request ${requestId}]` : ''}`);
    this.status = status;
    this.code = code;
    this.field = error.field || null;
    this.docs = error.docs || null;
    this.requestId = requestId;
    this.body = body || {};
  }
}

class BadRequestError extends APIError {}          // 400 / 422: the request is wrong (see `field`)
class AuthenticationError extends APIError {}      // 401: the key is missing, wrong or revoked
class PaymentRequiredError extends APIError {}     // 402: the plan doesn't allow it
class PermissionDeniedError extends APIError {}    // 403: the key may not do this
class NotFoundError extends APIError {}            // 404: no such object in this workspace
class ConflictError extends APIError {}            // 409: the object's state doesn't allow it
class ServerError extends APIError {}              // 5xx (already retried)

/** 429: too many requests; `retryAfter` is the seconds WbizTool asked to wait (already retried). */
class RateLimitError extends APIError {
  constructor(status, body, headers) {
    super(status, body, headers);
    const value = headers && headers.get ? Number(headers.get('retry-after')) : NaN;
    this.retryAfter = Number.isFinite(value) ? value : null;
  }
}

const BY_STATUS = { 400: BadRequestError, 401: AuthenticationError, 402: PaymentRequiredError, 403: PermissionDeniedError,
  404: NotFoundError, 409: ConflictError, 422: BadRequestError, 429: RateLimitError };

function errorFor(status, body, headers) {
  const Cls = BY_STATUS[status] || (status >= 500 ? ServerError : APIError);
  return new Cls(status, body, headers);
}

module.exports = { WbizToolError, APIConnectionError, APIError, BadRequestError, AuthenticationError,
  PaymentRequiredError, PermissionDeniedError, NotFoundError, ConflictError, RateLimitError, ServerError, errorFor };
