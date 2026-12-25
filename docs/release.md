# TORQ local release checks

**Record date:** 24 December 2026, 15:20 UK (GMT).  
**Scope:** local prototype readiness only. This is not a live release, hosted deploy, payment, supplier, mail or reporting connection.

Gate 0 remains in force. See `docs/prototype-gates.md`. Live credential names in `.env.example` stay unset.

## Clean install

Requires Node 22+ and pnpm 10.

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm test
pnpm exec playwright install --with-deps
pnpm dev
```

Open `http://127.0.0.1:3000`. First staff lookup writes `data/local-staff-bootstrap.txt`. Do not commit `data/`.

`pnpm seed:local` writes the local catalogue, editorial seed and staff fixtures. Staff credentials stay in `data/local-staff-bootstrap.txt`.

A clean tree without `data/` can run `pnpm test`. The rollback snapshot skips missing local SQLite files.

## Isolated production build

Do not run `pnpm build` in a workspace that is already serving `pnpm dev` from `.next`. Copy the tree, set `distDir` to a separate folder, then:

```sh
pnpm build
TORQ_DATA_DIR=/tmp/torq-prod-data APP_MODE=local pnpm exec next start --hostname 127.0.0.1 --port 3001
```

`APP_MODE=production` refuses mock checkout. Keep local mode for the prototype server.

## Repeatable checks

With the local server already running:

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm test:e2e
pnpm exec playwright test --config tests/release/playwright.config.ts
```

`tests/release/` covers financial gates, privacy isolation, reporting honesty, staff MFA, a local SQLite rollback drill, and a Chrome / Chromium / Firefox / WebKit browser matrix.

Browser checks use desktop engine emulation at assigned CSS widths. They are not real iPhone, Android, Instagram in-app, or wallet tests.

## Journey the matrix covers

1. Home Drive and Shop CTAs stay ivory on deep green and sage.
2. First phone visit loads no Three.js, GLB, decoder or game audio before drive intent.
3. `/advertise` shows four `Unavailable · Not connected` rows and accepts a private enquiry. Public `GET /api/v1/enquiries` returns 404.
4. Two visitors cannot read each other's bags, receipts or orders.
5. Partnerships staff need password plus TOTP before the enquiry queue. Password-only and editor sessions cannot read it.
6. Route book 15% applies to the sample Field tee sage M as £34. Mock checkout takes no payment. `paid=1` is ignored. Cancel keeps the other tab's bag.
7. Chrome and Chromium can earn at least 5% on a rendered drive and apply £38.
8. Shop and route book stay reachable when WebGL is disabled.

## Production first visit at 390 px

Measured against the isolated production server, gzip where offered:

| Budget | Limit | Measured |
|---|---|---|
| Compressed initial JS | ≤170 KiB | 143.1 KiB |
| Total initial transfer | ≤600 KiB | 261.2 KiB |
| Game / GLB / decoder / audio before intent | 0 | 0 |

The earlier 280.0 KiB JS figure included a 143 KiB gzip Three.js chunk prefetched from Expedition links. Those links now use `prefetch={false}`. Drive still loads after intent. This measurement used an isolated production build on port 3002 after the non-drive fixes. The final matrix and screenshot pass have not been rerun. Dev-server bundles are larger and are not the budget measurement.

## Evidence

Assigned captures live under the release media folder:

- `home_360.png`, `home_390.png`, `home_768.png`, `home_1440.png`
- `drive_landscape.png`
- `reward_bag.png`
- `advertise_390.png`
- `drive_to_bag.mp4`

Home shots show ivory Drive and Shop labels, the updated poster, and the sample tee. Portrait drive footage shows the chase camera, road, HUD and controls. Landscape keeps HUD and controls in view; the car and road sit mostly outside the short canvas.

## Known gaps

- Holding Left for 400 ms leaves the corridor and crashes around 0.01–0.02 km. The release controls test fails on all four engines. The simulation worker owns that crash.
- Landscape drive is playable but the camera crop is poor.
- WebGL failure can leave Pause and a zero HUD with no labelled recovery. Shop and route book remain reachable.
- Workspace `pnpm typecheck` currently fails in `src/game/render/createRenderer.ts` while the other workers are still changing game files.
- Real devices, Instagram in-app browsers, wallets, live providers, mail and hosted deploy were not tested and stay closed.
- The full release matrix, shared production rebuild and assigned screenshots still need a rerun after the shop and simulation workers land.
