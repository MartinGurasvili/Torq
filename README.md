# TORQ

TORQ is an automotive clothing shop, print archive and journal. Expedition is its browser driving game: drive a mountain and coast road, and the distance you cover earns a discount tier for the shop.

This is a **local prototype**. It takes no real payments, places no supplier orders and sends no email. See [Current status](#current-status).

## Features

- **Shop**: a sample drop (Field tee and Pass crew), filters, product pages and a bag that persists per browser.
- **Expedition** (`/expedition`): a Three.js drive with traffic, fallen trees, rockfall and avalanche warnings. Steer with A/D or the arrow keys, brake with Space or Down, or use the on-screen controls.
- **Route book** (`/expedition/route-book`): five untimed text stages that earn the same tiers without driving or WebGL.
- **Rewards**: 5% at 0.5 km, 10% at 1.5 km, 15% at 3 km, 20% at 5 km and 25% at 10 km. A claimed reward lasts 48 hours and is spent once, at the mock checkout.
- **Archive, journal and leaderboard**, plus an optional Instagram section.
- **Advertise** (`/advertise`): a media kit and an enquiry form that saves to a private local inbox.
- **Staff admin** (`/admin`): password and TOTP sign-in with roles for content, assets, orders, campaigns, scores, enquiries and reports.

## Tech stack

Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, Three.js, Zod and SQLite through Node's built-in `node:sqlite`. Tests use Vitest and Playwright.

## Setup

You need Node 22 or later and pnpm 10.

```sh
pnpm install
pnpm dev
```

Open <http://localhost:3000>. No environment file is needed. The database is created and seeded in `data/` on first use.

**The Expedition car model is not in this repository.** `public/game/bracken.glb` is a purchased asset, so a fresh clone does not include it. Without it, `/expedition` shows its poster, but starting a drive ends with "The 3D pass could not start". The route book and the rest of the site still work. To enable the drive, put your licensed copy at `public/game/bracken.glb`. Git ignores that path.

**Staff sign-in:** the first staff sign-in attempt, or `pnpm seed:local`, creates local accounts and writes their password and TOTP secrets to `data/local-staff-bootstrap.txt`. Never commit that file. See [docs/admin.md](docs/admin.md).

## Environment variables

All are optional for local use. Put the ones you need in `.env.local`, which Git ignores.

**Do not leave path variables blank.** `.env.example` lists names with empty values. If you copy it, delete every line you don't fill in. A blank `TORQ_DATA_DIR` or `TORQ_SQLITE_PATH` is not treated as unset: shop data goes to a temporary database, other data files land in the repo root, and creating the staff accounts fails.

| Name | Purpose |
|---|---|
| `APP_MODE` | `local`, `test` or `production`. Falls back to `NODE_ENV`. Production mode refuses the mock checkout. |
| `NODE_ENV` | Set by Next.js. Leave it out of `.env.local`. |
| `TORQ_DATA_DIR` | Folder for local data. Default `data/`. |
| `TORQ_SQLITE_PATH` | Main database file. Default `data/torq.sqlite`. |
| `TORQ_SITE_ORIGIN` | Allowed site origin for write requests, and the Playwright base URL. |
| `TORQ_COOKIE_SECURE` | `1` forces secure cookies. |
| `SESSION_SECRET`, `TOKEN_KEY_REF` | Staff session and encryption keys, at least 32 characters. Generated locally if unset, required in production mode. |
| `INSTAGRAM_ACCESS_TOKEN`, `INSTAGRAM_USER_ID` | Required to fetch Instagram media. |
| `INSTAGRAM_TOKEN_EXPIRES_AT` | Token expiry date. Images are hidden after it. |
| `INSTAGRAM_APP_ID` | Reserved. Nothing uses it yet. |
| `INSTAGRAM_APP_SECRET`, `INSTAGRAM_CLIENT_SECRET` | Not used to connect. Audience reporting checks only whether they are set. |
| `TORQ_JOURNAL_INSTAGRAM_SQLITE_PATH` | Instagram database file. Default `data/journal-instagram.sqlite`. |
| `DATABASE_URL` | Reserved. Nothing uses it yet. |

These are also read but are not in `.env.example`:

| Name | Purpose |
|---|---|
| `TORQ_LOCAL_STAFF_PASSWORD` | Chooses the local staff password before the accounts are first created. |
| `TORQ_ENQUIRY_KEY` | Encryption key for enquiries. |
| `TORQ_ENQUIRIES_SQLITE_PATH`, `TORQ_REPORTING_SQLITE_PATH` | Database files for enquiries and reporting. |

Checkout refuses to run if any Shopify, Tapstitch, Stripe or mail credential is set.

## Scripts

| Command | What it does |
|---|---|
| `pnpm dev` | Development server on port 3000 |
| `pnpm build`, `pnpm start` | Production build and server |
| `pnpm typecheck` | TypeScript check |
| `pnpm lint` | ESLint |
| `pnpm test`, `pnpm test:watch` | Vitest, once or in watch mode |
| `pnpm test:e2e` | Playwright tests in `tests/e2e` |
| `pnpm seed:local` | Creates the local catalogue, editorial content and staff accounts |

Don't run `pnpm build` in a checkout where `pnpm dev` is running. Build in a separate copy. The build downloads its fonts from Google Fonts, so it needs network access. To run a production build with the mock checkout, set `APP_MODE=local`.

`pnpm test:integration` is defined, but `tests/integration` does not exist yet.

## Tests

`pnpm test` covers the simulation, replay, rewards, bag, checkout, staff sign-in, enquiries, reporting and Instagram. It needs no server.

One test currently fails: "changes outcome when the seed changes" in `tests/drive/determinism.test.ts`. It compares two seeds at 64 m, but every route now starts with the same 72 m straight.

The browser tests need Playwright's browsers and, for the drive, the car model:

```sh
pnpm exec playwright install --with-deps
pnpm test:e2e
pnpm exec playwright test --config tests/forms/playwright.config.ts
pnpm exec playwright test --config tests/release/playwright.config.ts
```

The release suite expects a server that is already running, and Google Chrome. It also saves captures to a fixed path outside the repo, set by `MEDIA_DIR` in `tests/release/browser-helpers.ts`.

## Folder layout

```text
src/app/             Pages and API routes (api/v1)
src/components/      Shared UI, plus advertise and editorial components
src/contracts/       Types shared between client, server and simulation
src/game/            Expedition: sim, definitions, render, host, input
src/server/          Services, rewards, connectors and the SQLite adapter
public/              Logo, product photos, placeholders and game assets
tests/               Vitest suites and Playwright specs
scripts/             Local seed script
docs/                Design notes and records
.agents/skills/      Three.js guidance for coding agents
```

## How Expedition works

The simulation decides what happens. The renderer only draws it.

- **Simulation** (`src/game/sim`, `src/game/definitions`): runs at a fixed 60 steps a second with integer units and a seed, so the same seed and inputs give the same result. It owns the road, speed, hazards, collisions and distance, and it doesn't use Three.js.
- **Renderer** (`src/game/render`): reads the simulation state and draws the road, coast, car, traffic and camera. It never changes the result.
- **Host** (`src/game/host`, `src/game/input`): loads the game when you press Drive, reads the controls, runs the loop and shows the HUD.
- **Server** (`src/server/services/runs.ts`): receives the recorded inputs in chunks and replays them through the same simulation. Rewards use that verified distance, not a figure from the browser.

More detail is in [docs/drive.md](docs/drive.md).

## Connecting Instagram

The home page and journal can show the account's own Instagram images. **This can't be completed from the app yet.** The server can fetch media, but public display needs a permission flag that no admin screen or API sets. Until that exists, fetched posts are withheld and the section reads "Instagram images are unavailable until the TORQ account is connected."

What works today:

1. Set `INSTAGRAM_ACCESS_TOKEN` and `INSTAGRAM_USER_ID` in `.env.local`, and `INSTAGRAM_TOKEN_EXPIRES_AT` if you know it. There is no login or token-refresh flow, so you must get the token from Meta yourself.
2. Restart the server and sign in to `/admin` as an editor or owner.
3. Open `/admin/journal-instagram` and choose Refresh. Disconnect hides all stored posts.

Setting an Instagram token or secret also makes audience reporting refuse imports and connection refreshes, because reporting blocks all live credentials in this prototype.

## Assets and licences

| Asset | Source | Licence |
|---|---|---|
| Expedition car (`bracken.glb`, not included) | Bought on Sketchfab from Kestrel_Rook_04, then modified | Sketchfab purchase licence. Do not redistribute the model. |
| Pines, boulder, rocks, peak, traffic car, asphalt and snow textures | [Tevy](https://tevy.dev) | CC0 1.0 |
| Basis Universal transcoder (`public/game/basis`) | [Binomial](https://github.com/BinomialLLC/basis_universal), via three.js | Apache 2.0 |
| Logo, favicon and Field tee photographs | Supplied by TORQ | All rights reserved |
| Images in `public/placeholders` | Made for this prototype | Placeholders, not TORQ photography |
| Three.js agent skills (`.agents/skills`) | [CloudAI-X/threejs-skills](https://github.com/CloudAI-X/threejs-skills) | MIT |

File-by-file sources for the game are in [docs/game-assets.md](docs/game-assets.md). The repository has no licence for the TORQ code itself.

## Current status

**Working locally:** shop, bag, route book, rewards, archive, journal, enquiries and staff admin. The drive also works once the car model is in place.

**Mock or local only:**

- Checkout is simulated. No card, wallet or payment provider is connected.
- Supplier orders are local records marked for manual handling. Nothing is sent to a supplier.
- Products, prices, stock and delivery details are samples, not offers.
- Rewards apply only to the mock checkout.
- Order history belongs to the browser. There are no customer accounts.
- Enquiries are stored locally and trigger no email.
- Audience figures read "Unavailable · Not connected". Instagram, TikTok, YouTube and Threads reporting is closed.

**Unfinished:**

- The coastal drive visuals are still in progress.
- The drive has no sound.
- Instagram display needs the permission control described above.
- Pass crew, the sage Field tee, and the archive and journal images are placeholders.
- There is no production deployment. Data is stored in local SQLite files.

Some files in `docs/` are dated records from 24 December 2026 and may describe earlier behaviour.
