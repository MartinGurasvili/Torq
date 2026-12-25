# TORQ commerce (local mock)

**Record date:** 24 December 2026, UK.  
**Scope:** isolated local checkout, account demo history, and supplier simulation.  
**This is not** a live shop, payment, discount, or fulfilment path.

## Separate provider gate

Local prototype approval does **not** open commerce providers. The following stay **closed** until a later named approval, isolated non-production proof, and recorded credentials:

| Path | Prototype state | Why it stays closed |
|---|---|---|
| Shopify catalogue, Storefront Cart, hosted checkout, discounts, webhooks, Customer Account API | disconnected | Separate connection permission; pinned API version; webhook verification over the raw body |
| Real payment, wallets, USDC | closed | No charge, no real wallet, no card data stored |
| Real discount codes | closed | Mock reward only; hosted checkout is not proven guest- or cart-bound |
| Tapstitch native Shopify connector | disconnected | Paying Tapstitch can start production; no connected supplier in this prototype |
| Tapstitch Open Platform | disconnected | Callback signing is unverified; inbound supplier callbacks are rejected |
| Mail / deployment | closed | No outbound mail, no public or private hosted release |

If any live credential name from `.env.example`’s future Shopify/Tapstitch/Stripe/mail set is present, commerce refuses to start (`PROVIDER_GATED`). Production mode also refuses mock checkout.

Gate 4 in the plan — isolated commerce proof with a real provider — remains a **separate** decision. Passing local mock tests is not that proof.

## What this slice owns

- Pages: `/checkout`, `/checkout/return`, `/account`, `/account/orders`, `/account/orders/[orderRef]`, `/account/rewards`
- APIs: `POST /api/v1/checkout`, `GET /api/v1/checkout/review`, `GET /api/v1/checkout/:ref/status`, `POST /api/v1/checkout/:ref/simulate` (local/test only), `GET /api/v1/account/orders`, `GET /api/v1/account/orders/:orderRef`, `GET /api/v1/account/rewards`
- Services: `src/server/services/commerce`
- Tables: `orders`, `order_lines`, `checkout_sessions`, `supplier_links`, `webhook_inbox`
- Tests: `tests/commerce`

Shop / vertical slice owns bag, catalogue, guest creation, reward application, and entitlement writes. Commerce **does not** write `entitlements`, `claims`, `reservations`, or `ledger`. Reserve, spend-once, and release run inside `withLocalTransaction` with the same `DatabaseSync` handle.

## Guest and account rules

- Cookie: `torq_guest`. Checkout and account **require an existing guest**. They do not create one.
- Account UI is **this browser’s local demo history**. It is not a verified or signed-in customer account.
- Another browser’s checkout, order, or reward is an opaque 404.
- No provider secrets, cart keys, discount codes, or guest cookies in URLs, logs, or commerce tables.

## Mock checkout behaviour

1. Re-read the server bag. Never trust a browser price.
2. Reject empty bags, stale revisions, unavailable lines, unmapped or conflicting catalogue rows, and expired rewards.
3. Sample illustration: Field tee, sage, M × 1, £40. After a mock 15% reward: £34 before delivery. Labelled sample, not an offer.
4. Sale lines, gift cards, tax, and shipping stay outside reward eligibility.
5. `POST /api/v1/checkout` needs `Idempotency-Key` and `{ revision }`. Same key and body returns the original checkout. Same key and a different body is 409.
6. Redirect is same-origin `/checkout/return?ref=…` only. The return page uses `ref` as a lookup key. Query values such as `paid=1` are ignored.
7. Start reserves an applied reward when settlement methods exist. If those methods are missing, checkout with a reward **fails closed**.
8. Spend happens only after a **server** simulated `paid` outcome, via `spendEntitlementOnce` in the same transaction as the local order write. URL input never settles.
9. After that server-confirmed mock payment, only the purchased snapshot lines are removed from the bag. Lines added after checkout start stay. Cancel, timeout, abandon, delayed payment, and query values such as `paid=1` keep the bag.
10. Duplicate simulated paid returns the original local order. One entitlement spend.

## Supplier simulation

After a local mock completion, each mapped line gets a `supplier_links` row in `pending_manual`. Commerce never auto-submits, never auto-pays, and never calls Tapstitch. Fixture rejection, tracking, cancellation, and refund can be recorded locally. Cancellation or refund does **not** reinstate a spent reward.

Live Shopify webhooks and supplier callbacks are rejected. Local fixture webhook ingest exists only for isolated tests: delivery ids are stored first, duplicates return the original result, and out-of-order paid events still spend once.

## Provider gate in code

See `src/server/services/commerce/provider-gate.ts`. Live credential names checked:

- `SHOPIFY_STORE_DOMAIN`, `SHOPIFY_API_VERSION`, `SHOPIFY_STOREFRONT_PRIVATE_TOKEN`
- `SHOPIFY_ADMIN_CLIENT_ID`, `SHOPIFY_ADMIN_CLIENT_SECRET`, `SHOPIFY_WEBHOOK_SECRET`, `SHOPIFY_CUSTOMER_CLIENT_ID`
- `TAPSTITCH_API_TOKEN`
- `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`
- `MAIL_PROVIDER_KEY`

## Tests

```sh
pnpm exec vitest run tests/commerce
```

Fixture tests cover catalogue mapping, exclusions, guest isolation, idempotency, one-use settlement, cancel/timeout, delayed payment, fail-closed settlement, supplier pending/reject/track, refund without reinstatement, webhook dedupe, and the provider gate.

Shop integration handshake runs when the vertical-slice modules exist. Full bag-to-order integration needs those modules plus a seeded local guest bag.

## Limitations

- No Shopify, Tapstitch, Stripe, mail, or deployment connection was made.
- No real order, charge, discount code, or supplier submission was created.
- Playwright MCP was not available in this run.
- Account history is guest-cookie scoped, not Customer Account API.
- Hosted checkout enforcement, wallet return, and production fulfilment remain untested and closed.
