// wbiztool-client: the API v2 client (WbizTool) and, for code written against API v1, WbizToolClient as before.
const { WbizToolClient, WbizToolError } = require('./client');
const { WbizTool } = require('./v2/client');
const errors = require('./v2/errors');
const webhooks = require('./v2/webhooks');

module.exports = {
  WbizTool,
  webhooks,
  APIError: errors.APIError,
  APIConnectionError: errors.APIConnectionError,
  BadRequestError: errors.BadRequestError,
  AuthenticationError: errors.AuthenticationError,
  PaymentRequiredError: errors.PaymentRequiredError,
  PermissionDeniedError: errors.PermissionDeniedError,
  NotFoundError: errors.NotFoundError,
  ConflictError: errors.ConflictError,
  RateLimitError: errors.RateLimitError,
  ServerError: errors.ServerError,
  WebhookVerificationError: webhooks.WebhookVerificationError,
  // API v1
  WbizToolClient,
  WbizToolError
};
