// Lift the blue in shaded snow and keep the warm lamps warm. Both backends
// grade linear HDR before their output pass converts it to the display space.
export const gradeSaturation = 0.94;
export const gradeShadows = [0.92, 0.99, 1.09] as const;
export const gradeHighlights = [1.035, 1.005, 0.955] as const;
export const gradeLuma = [0.2126, 0.7152, 0.0722] as const;
