/// <reference types="node" />
// Types of wbiztool-client: the API v2 client (WbizTool) in full; the v1 client (WbizToolClient) loosely.
import type { Operations } from './v2';

export * from './v2';

export interface WbizToolOptions {
  /** A v2 key (wbz_live_… or wbz_test_…); default: process.env.WBIZTOOL_API_KEY. */
  apiKey?: string;
  /** Default https://wbiztool.com/api/v2 */
  baseUrl?: string;
  /** Milliseconds per request (default 30000). */
  timeout?: number;
  /** Retries of 429, 5xx and network errors (default 2). */
  maxRetries?: number;
  /** Your own fetch (default the global one, Node 18+). */
  fetch?: typeof fetch;
}

export interface WbizTool extends Operations {}
export class WbizTool {
  constructor(options?: WbizToolOptions);
  /** The last answer's RateLimit-* headers. */
  lastRateLimit: Record<string, string>;
  /** Every item of a list method, page after page. */
  paginate<T>(listMethod: (options?: any) => Promise<{ data: T[]; next_cursor: string | null }>,
    params?: Record<string, unknown>): AsyncGenerator<T, void, unknown>;
}

export class WbizToolError extends Error {}
export class APIConnectionError extends WbizToolError {}
export class APIError extends WbizToolError {
  status: number;
  /** The stable error code (e.g. "invalid_phone"): branch on this. */
  code: string;
  field: string | null;
  docs: string | null;
  requestId: string | null;
  body: unknown;
}
export class BadRequestError extends APIError {}
export class AuthenticationError extends APIError {}
export class PaymentRequiredError extends APIError {}
export class PermissionDeniedError extends APIError {}
export class NotFoundError extends APIError {}
export class ConflictError extends APIError {}
export class RateLimitError extends APIError {
  retryAfter: number | null;
}
export class ServerError extends APIError {}
export class WebhookVerificationError extends WbizToolError {}

export namespace webhooks {
  /** The event when `body` (the raw body) is signed with `secret` and recent; throws WebhookVerificationError. */
  function verify(body: string | Buffer, headers: Record<string, string | string[] | undefined> | Headers, secret: string,
    options?: { tolerance?: number; now?: number }): { id: string; type: string; created_at: string; data: unknown };
  function signature(secret: string, timestamp: number | string, body: string | Buffer): string;
  const DEFAULT_TOLERANCE: number;
}

/** API v1 (client_id + api_key in the body). Kept for code written against v1; new code: WbizTool. */
export class WbizToolClient {
  constructor(options?: Record<string, unknown>);
  [method: string]: any;
}
