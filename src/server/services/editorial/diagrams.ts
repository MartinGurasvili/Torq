export type DiagramId =
  | "highlands-first-light"
  | "pine-shoulder"
  | "rocky-cut"
  | "alpine-shelf"
  | "unbadged-four"
  | "journal-pass";

export const DIAGRAMS: Record<
  DiagramId,
  { title: string; caption: string; alt: string }
> = {
  "highlands-first-light": {
    title: "Highlands, first light",
    caption: "Highlands, first light",
    alt: "Original diagram of a winding highland road at first light, with an unbadged expedition vehicle parked on the near shoulder.",
  },
  "pine-shoulder": {
    title: "Pine shoulder",
    caption: "Pine shoulder",
    alt: "Original diagram of a pine-lined pass and a clear gravel shoulder.",
  },
  "rocky-cut": {
    title: "Rocky cut",
    caption: "Rocky cut",
    alt: "Original diagram of a rocky mountain cut with a narrow tarmac ribbon.",
  },
  "alpine-shelf": {
    title: "Alpine shelf",
    caption: "Alpine shelf",
    alt: "Original diagram of an alpine snow shelf above a winding road.",
  },
  "unbadged-four": {
    title: "Unbadged expedition 4×4",
    caption: "Original unbadged study",
    alt: "Original diagram of an unbadged expedition four-wheel-drive vehicle, not a licensed model.",
  },
  "journal-pass": {
    title: "Notes from the pass",
    caption: "Notes from the pass",
    alt: "Original diagram used as the journal feature print for a local prototype story.",
  },
};

export function isDiagramId(value: string): value is DiagramId {
  return value in DIAGRAMS;
}
