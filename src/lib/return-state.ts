export type ReturnState = {
  path: string;
  colour?: string;
  size?: string;
  scrollY: number;
  focusId?: string;
};

const KEY = "torq.return";

export function saveReturnState(state: ReturnState): void {
  sessionStorage.setItem(KEY, JSON.stringify(state));
}

export function readReturnState(): ReturnState | null {
  const raw = sessionStorage.getItem(KEY);
  if (!raw) {
    return null;
  }
  try {
    return JSON.parse(raw) as ReturnState;
  } catch {
    return null;
  }
}

export function restoreReturnState(expectedPath: string): void {
  const state = readReturnState();
  if (!state || state.path !== expectedPath) {
    return;
  }
  window.scrollTo(0, state.scrollY);
  if (state.focusId) {
    document.getElementById(state.focusId)?.focus();
  }
}
