import type { runRenderSchedule } from "./schedule";

export type TorqSimBrowserApi = {
  runRenderSchedule: typeof runRenderSchedule;
};

export function readTorqSim(target: Window): TorqSimBrowserApi {
  const api = (target as Window & { TorqSim?: TorqSimBrowserApi }).TorqSim;
  if (!api) {
    throw new Error("TorqSim missing");
  }
  return api;
}

export function writeTorqSim(target: Window, api: TorqSimBrowserApi): void {
  (target as Window & { TorqSim?: TorqSimBrowserApi }).TorqSim = api;
}
