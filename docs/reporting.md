# Audience reporting

Local-only reporting for TORQ. Live Instagram, Threads, TikTok and YouTube reads stay closed. No outbound mail.

## Public contract

`getAudience(days: 7 | 30 | 90, fixture?: { scenario })` in `@/server/services/reporting` returns `AudienceProjection` from `@/contracts/audience`.

`GET /api/v1/audience?days=7|30|90` uses the same DTO. Default `days` is 30. Invalid days return 400.

Default public rows are four disconnected platforms, in order: Instagram, TikTok, YouTube, Threads. Copy is `Unavailable · Not connected`. Combined platform views stay omitted unless every publication and combination gate passes.

Named development fixtures (`success`, `partial`, `stale`, `restricted`, `zero`, `estimate`, `combined`) are labelled and ignored in production. They exist for advertise preview only.

## Private admin

`/admin/reports` and `/api/v1/admin/reports` require `await requireStaff("analyst")`. Unauthenticated pages redirect to `/admin/login`. Partnerships-only staff cannot read analyst alerts, evidence or windows.

Analyst alerts live in `data/reporting.sqlite`. They are not written to the enquiry notification queue. Summaries contain no payloads or personal data.

Evidence files live under `data/reporting-evidence/` and are never served from `public/`.

## Provider rules

- Instagram content views use `views`, not profile views, reach or follower counts.
- Threads account views are profile visits and are rejected.
- TikTok Display API `view_count` is a lifetime counter. Snapshot differences are estimates and stay out of exact totals.
- YouTube Analytics stays private. Public YouTube rows need a separately licensed owner-supplied non-API report. Lifetime channel views are rejected.
- True zero is shown only when a provider reported zero.
- Missing baselines, removed posts, incomplete inventories and negative corrections create gaps. Values are not clamped, filled or extrapolated.
- Today and incomplete provider tails are excluded. YouTube days are `America/Los_Angeles`. Equal date strings in different zones are not treated as the same window.
- Feeds go stale 48 hours after the last successful fetch. Auth failure or two missed runs raise an analyst alert.

## Limits

This prototype does not call live APIs, store live tokens, send mail, or publish a combined total from uncleared sources. Playwright MCP was not available in this run.
