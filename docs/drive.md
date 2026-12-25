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

The first `600_000` mm stay free of static hazards. Traffic spawns only from `1_200_000` mm so oncoming cars cannot enter that opening stretch. A fallen tree occupies a published envelope that blocks the centre lane; collision uses `sMm`, `lateralMm`, `lengthMm` and `widthMm` from `SimState.hazards`. The renderer must draw that same envelope from `sampleRoad(hazard.sMm)`.

`torq-sim-3` changes authority behaviour. New runs take `SIM_VERSION` from the loaded sim and stamp `pathBuild` for the current cliff centreline. Stored older checkpoints are never replayed by this build. The next resume, chunk submit, finish, or claim of an unfinished older drive or practice run, including a `torq-sim-3` run started on the earlier path, marks it `abandoned` and returns `SIM_VERSION_MISMATCH` with “This run used an older drive simulation. Start a fresh run.” Finished older runs, recorded distances, and rewards already earned stay intact. Checkpoints from different sim versions or path builds are never mixed.

The cliff centreline is a sequence of smooth bends. A clear bend is a same-direction heading change of at least 35°. Linked S-bends reverse through 50–90°, and a hairpin of 120° or more appears about once a minute. Hairpins use gravel so the car slows into the turn. Static hazards and traffic stay out of hairpins, and traffic that would meet an avalanche is omitted.

Vehicle: `maxHeadingMilliDeg=12000`, `latFromHeading=36000`, start speed `180` mm/tick. Lateral step is `(heading * speed * grip) / (36000 * 256)`.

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

## Tests

```sh
pnpm exec vitest run tests/drive
```

Coverage includes contract signatures, determinism, 10,000 seed windows, joins, GameHost half-open replay, JSON checkpoints, hazard escape proofs and trajectories, accessibility inputs, tap and hold inputs at 100 / 400 / 1000 ms, shoulder recovery, a scripted 500 m driver, concurrent isolated replays, a 600-tick performance batch, actual browser replay, and concurrent local claim/reserve/spend.

## Browser replay, 24 December 2026

Headless comparison of Node versus system Chrome, Playwright Chromium, Firefox and WebKit. Same seed `424242`, 360 authority ticks, identical input changes. Render schedules 30 / 60 / 120 only change frame cadence; authority stays 60 Hz.

| Engine | User agent | Launch | Replay 30+60+120 |
|---|---|---:|---:|
| Node | Vitest host | — | baseline |
| System Chrome | HeadlessChrome/157.0.0.0 | 342 ms | 29 ms |
| Playwright Chromium | HeadlessChrome/161.0.8219.4 | 149 ms | 23 ms |
| Firefox | Firefox/162.0 | 1136 ms | 25 ms |
| WebKit | Safari/605.1.15 Version/27.2 | 233 ms | 23 ms |

All engines and Node matched under `torq-sim-2`: `tick=360`, `highWaterMm=113700`, `crashed=true`, `crashReason=corridor`, `hash=4dbee151`. Frame counts: 30 Hz → 180 frames / 360 steps; 60 Hz → 360 / 360; 120 Hz → 720 frames with 360 interpolate-only frames. Bundle time 264 ms. The shared replay schedule holds steer `55` from tick 240 through 360, which is long enough to reach the far corridor edge.

Limitations: headless Linux only; not a real-device or in-app Instagram run. App browser journeys belong to the release worker. Playwright MCP was not listed. WebKit needed host libraries after the browser binary install.

## Concurrent local rewards

Isolated SQLite file, eight claim workers, six reserve workers, six spend workers.

- Same finished 3.00 km run: 1 claim row, 1 available 15% entitlement. Five claim calls returned that entitlement; three returned `RATE_LIMITED` under the current claim ceiling.
- Concurrent reserve with distinct keys: 1 reservation, 5 `CONFLICT`.
- Concurrent spend of that reservation and order: 1 ledger spend, later calls duplicate-success.
- Concurrent reserve with one idempotency key: 5/5 returned the same reservation id.

These checks call the local reward service. They do not open checkout or a live provider.
