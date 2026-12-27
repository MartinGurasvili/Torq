# Expedition drive simulation

Public contract: shop `sim-interface-contract.md`. Steering is **-100..100**, brake is **0..100**. There is no second public input scale.

Owners:

- `src/game/sim/` and `src/game/definitions/`: drive verification
- renderer, input, GameHost, rewards, server replay wiring: shop / vertical slice

Definitions contain no money, percentages, or campaign TTL. `CHECKPOINT_MM` is distance only.

## Clock and versions

- `SIM_VERSION = "torq-sim-3"`
- `TICK_HZ = 60`
- `CHUNK_LENGTH_MM = 128_000`
- Authority uses integer millimetres, mm/tick, millidegrees, and a Q15 sine table. No `Date`, `Math.random`, or transcendental calls in the step path.
- Long stalls pause. Skipped ticks are never awarded.

## Public API (`@/game/sim`)

```ts
createWorld(seed, simVersion) => WorldView
createInitialState({ seed, simVersion }) => SimState
step(state, input, world) => SimState
interpolate(prev, next, alpha) => VisualPose
creditedDistanceMm(state) => number
replayChunk(state, world, chunk) => { state, result }
introDriveInput(state, world) => SimInput
sampleCliffRoad(world, sMm) => RoadSample
INTRO_HANDOVER_TICK
```

`sampleRoad` and `chunksAround` samples also carry `curvatureMilliDegPerM`, `wallSide` and `seaSide`. Cliff-road units and renderer placement are in the published path note. Intro ticks before `INTRO_HANDOVER_TICK` use `introDriveInput`. Replay still consumes the recorded intro inputs.

`step` is pure for a given `(state, input, world)`. The world object is a seed-derived cache and may extend generated chunks. Visual rebase every ~1 km is renderer-only; `sampleRoad` uses absolute `sMm`.

## Tick and replay rules

- Spawn `tick` is `0`. Server `verified_tick` starts at `0`.
- `replayChunk` requires `firstTick === state.tick`. The window is half-open: process ticks `firstTick <= tick < lastTick`.
- After success, `state.tick === lastTick` and `verifiedTick === lastTick`. GameHost’s first chunk is `{ firstTick: 0, lastTick: 60 }`.
- Hold the last `{steer, brake}` between changes. Neutral before the first change. Changes belong on ticks inside the half-open window.
- Pause ranges are inclusive ticks inside that window. They do not run physics and do not award distance. Session `tick` still advances so the next chunk does not gap.
- Reject unknown `simVersion`, gaps, overlaps, unsorted or out-of-range input, and invalid pauses.
- Identical duplicate writes are a server idempotency concern. Replaying the same start state and chunk is deterministic.

## Distance

`highWaterMm = max(previousHighWater, validConnectedS)` after movement up to first impact. Backtracking, circling, switchback shortcuts, and origin rebases never add distance. The vehicle stays on the current spline neighbourhood; it never snaps to the nearest road across a hairpin.

## Handling

The car is a weighty off-road drive. Steering ramps heading toward the requested lock and self-centres on release. Lateral motion comes from heading, speed and surface grip. A short tap is a small lane correction. Holding Left for 400 ms stays on the road.

Speed approaches the current surface or shoulder target by the surface accel and drag each tick. A shoulder or surface change does not snap the speed. Mud and gravel shoulders still accelerate from rest.

The wall-side shoulder scrapes and slows. The sea-side edge ends the run. The far wall corridor still ends the run.

The first `600_000` mm stay free of static hazards. On the Alpine Pass, one oncoming car uses each early passing zone; later passing zones can have two. A fallen tree occupies a published envelope that blocks the centre lane; collision uses `sMm`, `lateralMm`, `lengthMm` and `widthMm` from `SimState.hazards`. The renderer must draw that same envelope from `sampleRoad(hazard.sMm)`.

`torq-sim-3` changes authority behaviour. New runs take `SIM_VERSION` from the loaded sim and stamp `pathBuild` for the current cliff centreline. Stored older checkpoints are never replayed by this build. The next resume, chunk submit, finish, or claim of an unfinished older drive or practice run, including a `torq-sim-3` run started on the earlier path, marks it `abandoned` and returns `SIM_VERSION_MISMATCH` with “This run used an older drive simulation. Start a fresh run.” Finished older runs, recorded distances, and rewards already earned stay intact. Checkpoints from different sim versions or path builds are never mixed.

The curated Alpine Pass (`alpine-pass-5`) uses irregularly spaced bearings and elevation controls. Grade stays continuous through crests and descents, and the 12 km course returns to the same elevation and bearing at its seam. Every run shares that same survey so both collision verification and the leaderboard use the rendered road. Seeded routes still generate their own linked bends and gravel hairpins; their static hazards and traffic stay out of those hairpins. Alpine Pass traffic that would meet an avalanche is omitted.

Vehicle: `maxHeadingMilliDeg=12000`, `latFromHeading=36000`, fresh Alpine Pass start speed `463` mm/tick (100 km/h), other routes `180` mm/tick. Lateral step is `(heading * speed * grip) / (36000 * 256)`.

| Surface | Heading ramp | Centre /64 | Grip | Top speed | Shoulder top | Shoulder drag |
|---|---:|---:|---:|---:|---:|---:|
| tarmac | 240 | 12 | 256 | 417 | 250 | 3 |
| gravel | 200 | 10 | 196 | 340 | 210 | 4 |
| mud | 170 | 8 | 160 | 240 | 160 | 5 |
| ice | 140 | 6 | 112 | 300 | 190 | 2 |

Heading units are millidegrees per tick. Speeds and drag are mm/tick.

## Surfaces, biomes, hazards

Surfaces: `tarmac`, `gravel`, `mud`, `ice`.  
Biomes: `highlands` → `pine` → `rocky` → `alpine`, then seeded mixes.  
Hazards: `oncoming`, `truck`, `tree`, `rockfall`, `avalanche`. Snow is alpine atmosphere; the warned snow event is `avalanche`.

Each placed static hazard has a warning floor of 180 ticks, lengthened for ice and speed, plus a proved shoulder escape. Failed proofs omit the hazard. Runtime warning and collision are keyed off route `sMm` using that same warning distance, so every quality mode sees the same schedule even if speed varies.

Oncoming traffic uses the positive lane; trucks use the negative lane. The spawn centre stays clear.

## Renderer notes

Read `SimState.traffic`, `SimState.hazards`, `world.sampleRoad`, and `world.chunksAround`. `interpolate` is visual only: wheel spin, body roll, suspension. Collision bounds and hazard timing do not change with quality.

Traffic paint, the once-per-run festive car, lamps, snow grooves and road wear are visual only. See [the asset ledger](game-assets.md) for local traffic models.

## Tests

```sh
pnpm exec vitest run tests/drive
```

Coverage includes contract signatures, determinism, 10,000 seed windows, joins, GameHost half-open replay, JSON checkpoints, hazard escape proofs and trajectories, accessibility inputs, tap and hold inputs at 100 / 400 / 1000 ms, shoulder recovery, a scripted 500 m driver, concurrent isolated replays, a 600-tick performance batch, actual browser replay, and concurrent local claim/reserve/spend.

Browser replay compares the same 60 Hz authority inputs at 30, 60 and 120 Hz render schedules in Node, system Chrome, Playwright Chromium, Firefox and WebKit. Install the pinned test browsers with `pnpm exec playwright install chromium firefox webkit` and run `pnpm exec vitest run tests/drive/browser-replay.test.ts`.

## Concurrent local rewards

Isolated SQLite file, eight claim workers, six reserve workers, six spend workers.

- Same finished 3.00 km run: 1 claim row, 1 available 15% entitlement. Five claim calls returned that entitlement; three returned `RATE_LIMITED` under the current claim ceiling.
- Concurrent reserve with distinct keys: 1 reservation, 5 `CONFLICT`.
- Concurrent spend of that reservation and order: 1 ledger spend, later calls duplicate-success.
- Concurrent reserve with one idempotency key: 5/5 returned the same reservation id.

These checks call the local reward service. They do not open checkout or a live provider.

## Mobile practice build

Run `pnpm build:pages` to generate the standalone game in `out/Torq/`. Serve `out` over a local HTTP server and open `/Torq/` to check the project path. GitHub Pages serves the contents of that directory from the root of the `gh-pages` branch at https://martingurasvili.github.io/Torq/.

This build uses the same simulation and renderer with generic traffic models. Scores stay in local storage. Practice runs skip server sessions, replay uploads, leaderboard placement and discount claims. The build script copies an explicit list of game assets and excludes the private traffic models.
