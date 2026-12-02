# API limits

## Rate limits
The public API allows 120 requests per minute per workspace on Pro and Team. Enterprise limits are negotiated during onboarding.

## When you hit the limit
When the limit is exceeded, the API returns HTTP 429 with a Retry-After header. Clients should back off for the number of seconds in that header and retry with jitter.

## Batch exports
Batch exports are limited to 10 concurrent jobs. Each job returns a signed download URL that expires after 24 hours.

## Bursts
Short bursts up to 20 requests above the per-minute limit are allowed if the workspace stayed under the limit for the previous minute. Sustained traffic above the limit is throttled.

## Increasing limits
Team workspaces can request a higher limit from the workspace settings page. Requests are reviewed within one business day and applied without downtime.
