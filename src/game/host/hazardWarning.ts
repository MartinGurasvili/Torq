/** +lateral is the road's right, which the chase camera draws on screen-right. */
export function escapeSideLabel(escapeLateralMm: number): "left" | "right" {
  return escapeLateralMm >= 0 ? "right" : "left";
}
