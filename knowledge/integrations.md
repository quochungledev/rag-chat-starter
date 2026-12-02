# Integrations and webhooks

## Signing
Webhooks are signed with HMAC-SHA256. Verify the signature using the endpoint secret before processing any payload.

## Retries
Failed deliveries are retried 3 times with exponential backoff over 15 minutes. After the final retry the event moves to a dead-letter queue, visible in Settings, Webhooks.

## Available integrations
Slack, Microsoft Teams, Linear, and GitHub integrations are available on Team and Enterprise. Zapier is available on all paid plans.

## Custom endpoints
Any HTTPS endpoint can subscribe to events. Endpoints must answer within 10 seconds and return a 2xx status. Non-HTTPS endpoints are rejected at creation time.

## Testing
Each endpoint has a Send test event button. Test events use the same signing scheme as production and are marked with a test flag in the payload.
