# Changelog

## 1.0.0 (2026-12-18)

### Added
- `WbizTool`, the client for API v2 (`https://wbiztool.com/api/v2`): a Bearer key (`wbz_live_…` / `wbz_test_…`, or
  `WBIZTOOL_API_KEY`), one method per operation (messages, batches, numbers, reminders, media, number checks,
  webhooks, opt-outs, conversations), TypeScript declarations for every object and method (`types/`).
- Every POST carries an `Idempotency-Key` (yours via `idempotencyKey`, or a new one per call) kept across the client's
  own retries, so a retried send never sends twice.
- 429 and 5xx answers and network errors are retried (`maxRetries`, default 2), waiting `Retry-After` when sent;
  `lastRateLimit` holds the last `RateLimit-*` headers.
- Typed errors (`BadRequestError`, `AuthenticationError`, `PaymentRequiredError`, `PermissionDeniedError`,
  `NotFoundError`, `ConflictError`, `RateLimitError`, `ServerError`, `APIConnectionError`) with `code`, `field`, `docs`
  and `requestId`.
- `client.paginate(client.listX, filters)` (an async iterator over every page); `webhooks.verify()` for deliveries.
- Webhook event types `inbox.message.received`, `number.connected` and `number.disconnected` (live on the server
  2026-12-17): `WebhookEventType`, and the event's `data` with `conversation`, a `ConversationMessage` and `replayed`.

### Changed
- Node 18 or later (v2 uses the built-in fetch).

### Unchanged
- `WbizToolClient` (API v1) and `WbizToolError` work as in 0.2.0.

## 0.2.0 (2026-10-18)

### Fixed
- `scheduleMessage()` works: it sent `schedule_time`, which the API doesn't read, so every call was refused.
  It now sends `date` (`DD/MM/YYYY`), `time` (`HH:MM`) and `timezone` (option `timezone`, default `UTC`).
  `scheduleTime` can be a `Date` (sent as its exact moment, in UTC) or a string `'YYYY-MM-DD HH:MM[:SS]'` /
  `'DD/MM/YYYY HH:MM'`; or pass `date` and `time` in the API's format. `groupName` schedules for a group;
  `msgType` may be a string.
- `getWhatsAppClients()` calls `/whatsapp-client/list/` (it called `/list_whatsapp_clients/`, which doesn't exist).
- `getWhatsAppClientStatus()` calls `/whatsapp-client/status/` (it called `/whatsapp_client_status/`, which
  doesn't exist).
- `getMessageHistory()` calls `/report/` (it called `/history_msgs/`, which doesn't exist). It now takes
  `{ startDate, endDate, page, whatsappClient }` (the old `phone` / `limit` / `offset` options were never
  supported by the API) and sends `page` as a number.
- Uploads (`imagePath` / `filePath`) no longer crash when an optional field such as `countryCode` is left out
  (form-data threw on `undefined`).

### Changed
- Failed requests throw `WbizToolError` (message format unchanged: `API error: <status> - <body>`), with
  `status`, `data` and `apiMessage`. This now includes refusals the API answers with HTTP 200 and
  `"status": 0` (e.g. scheduling errors, `cancelMessage()` on a message already sent), which used to resolve
  as a normal result. A disconnected number in `getWhatsAppClientStatus()` still resolves.
- `whatsappClient` is optional in the constructor (cancel, list and history don't need it); every send and
  schedule method takes `whatsappClient` to override the default.
- New `timeout` constructor option (default 60000 ms; requests had none).
- The npm package contains only `src/`, the README and this changelog.

### Added
- `WbizToolError` export.
- Unit tests (`npm test`, node:test with mocked HTTP).

## 0.1.0

- First release.
