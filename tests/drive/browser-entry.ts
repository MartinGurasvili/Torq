import {
  SIM_VERSION,
  TICK_HZ,
  createInitialState,
  createWorld,
  creditedDistanceMm,
  interpolate,
  replayChunk,
  step,
} from "../../src/game/sim/index";
import { hashState } from "../../src/game/sim/hash";
import { writeTorqSim } from "./browser-api";
import { runRenderSchedule } from "./schedule";

const api = {
  SIM_VERSION,
  TICK_HZ,
  createWorld,
  createInitialState,
  step,
  interpolate,
  replayChunk,
  creditedDistanceMm,
  hashState,
  runRenderSchedule,
};

writeTorqSim(window, api);

export default api;
