import type { SimModule } from "@/contracts/sim";

export async function loadSimModule(): Promise<SimModule | null> {
  try {
    const loaded = (await import("@/game/sim")) as Partial<SimModule>;
    if (
      typeof loaded.createWorld === "function" &&
      typeof loaded.createInitialState === "function" &&
      typeof loaded.step === "function" &&
      typeof loaded.replayChunk === "function" &&
      typeof loaded.speedGrade === "function" &&
      typeof loaded.SIM_VERSION === "string"
    ) {
      return loaded as SimModule;
    }
    return null;
  } catch {
    return null;
  }
}
