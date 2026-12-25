import { readFileSync } from "node:fs";
import { chromium, firefox, webkit, type Browser, type BrowserType } from "@playwright/test";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bundleBrowserSim } from "./bundle";
import { runRenderSchedule, type RenderHz, type ScheduleResult } from "./schedule";

const SEED = 424242;
const LAST_TICK = 360;
const CHANGES = [
  { tick: 0, steer: 0, brake: 0 },
  { tick: 40, steer: 35, brake: 0 },
  { tick: 90, steer: -20, brake: 15 },
  { tick: 160, steer: 0, brake: 0 },
  { tick: 240, steer: 55, brake: 0 },
];
const RENDER_HZ: RenderHz[] = [30, 60, 120];

type EngineName = "chrome" | "chromium" | "firefox" | "webkit";

type EngineRun = {
  engine: EngineName;
  userAgent: string;
  launchMs: number;
  results: ScheduleResult[];
  replayMs: number;
};

const engines: Array<{ name: EngineName; type: BrowserType; channel?: string }> = [
  { name: "chrome", type: chromium, channel: "chrome" },
  { name: "chromium", type: chromium },
  { name: "firefox", type: firefox },
  { name: "webkit", type: webkit },
];

let bundleFile = "";
let bundleMs = 0;
const browsers = new Map<EngineName, { browser: Browser; launchMs: number; userAgent: string }>();
const nodeResults = new Map<RenderHz, ScheduleResult>();
const engineRuns: EngineRun[] = [];

function comparable(result: ScheduleResult) {
  return {
    tick: result.tick,
    highWaterMm: result.highWaterMm,
    crashed: result.crashed,
    crashReason: result.crashReason,
    hash: result.hash,
    simSteps: result.simSteps,
  };
}

beforeAll(async () => {
  const bundled = await bundleBrowserSim();
  bundleFile = bundled.file;
  bundleMs = bundled.ms;
  for (const hz of RENDER_HZ) {
    nodeResults.set(hz, runRenderSchedule({ seed: SEED, lastTick: LAST_TICK, renderHz: hz, changes: CHANGES }));
  }
  for (const engine of engines) {
    const started = Date.now();
    const browser = await engine.type.launch({
      headless: true,
      ...(engine.channel ? { channel: engine.channel } : {}),
    });
    const page = await browser.newPage();
    const userAgent = await page.evaluate(() => navigator.userAgent);
    await page.close();
    browsers.set(engine.name, { browser, launchMs: Date.now() - started, userAgent });
  }
}, 120_000);

afterAll(async () => {
  for (const entry of browsers.values()) {
    await entry.browser.close();
  }
});

describe("browser replay comparison", () => {
  it("matches Node across Chrome, Chromium, Firefox and WebKit at 30/60/120", async () => {
    const source = readFileSync(bundleFile, "utf8");
    const baseline = nodeResults.get(60);
    expect(baseline).toBeDefined();

    for (const hz of RENDER_HZ) {
      const node = nodeResults.get(hz);
      expect(node).toBeDefined();
      expect(comparable(node!)).toEqual(comparable(baseline!));
      expect(node!.tick).toBe(LAST_TICK);
    }

    for (const engine of engines) {
      const launched = browsers.get(engine.name);
      expect(launched).toBeDefined();
      const page = await launched!.browser.newPage();
      await page.setContent("<!doctype html><html><body>torq-sim</body></html>");
      await page.addScriptTag({ content: source });
      const started = Date.now();
      const results = (await page.evaluate(
        ({ seed, lastTick, changes, schedules }) => {
          const sim = (
            window as Window & {
              TorqSim?: { runRenderSchedule: typeof runRenderSchedule };
            }
          ).TorqSim;
          if (!sim) throw new Error("TorqSim missing");
          return schedules.map((renderHz) =>
            sim.runRenderSchedule({ seed, lastTick, renderHz, changes }),
          );
        },
        { seed: SEED, lastTick: LAST_TICK, changes: CHANGES, schedules: RENDER_HZ },
      )) as ScheduleResult[];
      const replayMs = Date.now() - started;
      await page.close();

      engineRuns.push({
        engine: engine.name,
        userAgent: launched!.userAgent,
        launchMs: launched!.launchMs,
        results,
        replayMs,
      });

      for (const result of results) {
        const node = nodeResults.get(result.renderHz);
        expect(comparable(result)).toEqual(comparable(node!));
        expect(result.tick).toBe(LAST_TICK);
        if (result.renderHz === 120) {
          expect(result.interpolatedFrames).toBeGreaterThan(0);
        }
        if (result.renderHz === 30) {
          expect(result.frames).toBeLessThan(result.simSteps);
        }
      }
    }

    const summary = {
      seed: SEED,
      lastTick: LAST_TICK,
      bundleMs,
      node: RENDER_HZ.map((hz) => nodeResults.get(hz)),
      engines: engineRuns,
    };
    console.log(`TORQ_BROWSER_REPLAY ${JSON.stringify(summary)}`);
  }, 120_000);
});
