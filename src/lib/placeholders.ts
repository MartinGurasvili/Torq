export type GarmentColour = "sage" | "ivory" | "pine" | "white";

const TEE: Record<GarmentColour, string> = {
  sage: "/placeholders/garment-sage.jpg",
  ivory: "/placeholders/garment-ivory.jpg",
  pine: "/placeholders/garment-pine.jpg",
  white: "/products/field-tee-white.png",
};

const CREW: Record<Exclude<GarmentColour, "white">, string> = {
  sage: "/placeholders/crew-sage.jpg",
  ivory: "/placeholders/crew-ivory.jpg",
  pine: "/placeholders/crew-pine.jpg",
};

const FIELD_TEE_PHOTOS: Partial<Record<GarmentColour, string[]>> = {
  pine: ["/products/field-tee-pine.jpg", "/products/field-tee-pine-boxy.jpg"],
  ivory: ["/products/field-tee-ivory.jpg", "/products/field-tee-ivory-alt.jpg"],
  white: ["/products/field-tee-white.png"],
};

function garmentColourKey(colour?: string): GarmentColour {
  if (colour === "ivory" || colour === "pine" || colour === "sage" || colour === "white") {
    return colour;
  }
  return "sage";
}

export function preferredGarmentColour(
  colours: Array<{ colour: string; hex?: string }>,
  requested?: string,
  slug?: string,
): string {
  if (requested && colours.some((item) => item.colour === requested)) {
    return requested;
  }
  if (slug === "field-tee" && colours.some((item) => item.colour === "pine")) {
    return "pine";
  }
  return colours.find((item) => item.colour === "sage")?.colour ?? colours[0]?.colour ?? "sage";
}

export function preferredGarmentHex(
  colours: Array<{ colour: string; hex: string }>,
  requested?: string,
  slug?: string,
): string {
  const colour = preferredGarmentColour(colours, requested, slug);
  return colours.find((item) => item.colour === colour)?.hex ?? "#536653";
}

export function garmentPhotoShots(slug: string, colour?: string): string[] {
  const key = garmentColourKey(colour);
  if (slug === "field-tee") {
    return FIELD_TEE_PHOTOS[key] ?? [];
  }
  return [];
}

export function garmentPlaceholderSrc(slug: string, colour?: string): string {
  const shots = garmentPhotoShots(slug, colour);
  if (shots[0]) {
    return shots[0];
  }
  const key = garmentColourKey(colour);
  if (slug === "pass-crew") {
    return CREW[key === "white" ? "ivory" : key];
  }
  return TEE[key];
}

export function garmentImageAlt(slug: string, title: string, colour: string): string {
  if (garmentPhotoShots(slug, colour).length > 0) {
    return `${title} in ${colour}. Owner-supplied product photograph.`;
  }
  return `Placeholder study of the sample ${title} in ${colour}. Not a TORQ product photograph.`;
}

export const ARCHIVE_PLACEHOLDERS: Record<string, string> = {
  "highlands-first-light": "/placeholders/archive-highlands.jpg",
  "pine-shoulder": "/placeholders/archive-pine.jpg",
  "rocky-cut": "/placeholders/archive-rocky.jpg",
  "alpine-shelf": "/placeholders/archive-alpine.jpg",
  "unbadged-four": "/placeholders/archive-unbadged.jpg",
  "journal-pass": "/placeholders/journal-pass.jpg",
};
