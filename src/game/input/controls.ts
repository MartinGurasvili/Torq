import type { SimInput } from "@/contracts/sim";

export type ControlState = {
  left: boolean;
  right: boolean;
  brake: boolean;
};

export function emptyControls(): ControlState {
  return { left: false, right: false, brake: false };
}

export function quantizeInput(controls: ControlState): SimInput {
  let steer = 0;
  // torq-sim-3: positive steer increases +lateral, and +lateral is the road's right.
  // The chase camera draws +lateral on screen-right, so Left sends negative steer.
  if (controls.left && !controls.right) {
    steer = -100;
  } else if (controls.right && !controls.left) {
    steer = 100;
  }
  return { steer, brake: controls.brake ? 100 : 0 };
}

export function bindKeyboard(
  target: Window,
  onChange: (next: ControlState) => void,
  read: () => ControlState,
): () => void {
  const down = (event: KeyboardEvent) => {
    const current = read();
    if (event.key === "a" || event.key === "A" || event.key === "ArrowLeft") {
      onChange({ ...current, left: true });
    }
    if (event.key === "d" || event.key === "D" || event.key === "ArrowRight") {
      onChange({ ...current, right: true });
    }
    if (event.key === " " || event.key === "ArrowDown") {
      event.preventDefault();
      onChange({ ...current, brake: true });
    }
  };
  const up = (event: KeyboardEvent) => {
    const current = read();
    if (event.key === "a" || event.key === "A" || event.key === "ArrowLeft") {
      onChange({ ...current, left: false });
    }
    if (event.key === "d" || event.key === "D" || event.key === "ArrowRight") {
      onChange({ ...current, right: false });
    }
    if (event.key === " " || event.key === "ArrowDown") {
      onChange({ ...current, brake: false });
    }
  };
  const clear = () => onChange(emptyControls());
  target.addEventListener("keydown", down);
  target.addEventListener("keyup", up);
  target.addEventListener("blur", clear);
  return () => {
    target.removeEventListener("keydown", down);
    target.removeEventListener("keyup", up);
    target.removeEventListener("blur", clear);
  };
}
