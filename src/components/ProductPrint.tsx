"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { GarmentPrint } from "@/components/GarmentPrint";
import { garmentPhotoShots, preferredGarmentHex } from "@/lib/placeholders";

const COLOUR_SWATCHES = [
  { colour: "sage", hex: "#536653" },
  { colour: "ivory", hex: "#FCF8EE" },
  { colour: "pine", hex: "#173B2A" },
  { colour: "white", hex: "#FFFFFF" },
];

function colourFromLocation(fallbackColour: string) {
  return new URLSearchParams(window.location.search).get("colour") ?? fallbackColour;
}

export function ProductPrint({
  slug,
  title,
  fallbackColour,
  fill,
}: {
  slug: string;
  title: string;
  fallbackColour: string;
  fill: string;
}) {
  const searchParams = useSearchParams();
  const [colour, setColour] = useState(searchParams.get("colour") ?? fallbackColour);

  useEffect(() => {
    const sync = () => setColour(colourFromLocation(fallbackColour));
    sync();
    window.addEventListener("torq-product-selection", sync);
    window.addEventListener("popstate", sync);
    return () => {
      window.removeEventListener("torq-product-selection", sync);
      window.removeEventListener("popstate", sync);
    };
  }, [fallbackColour]);

  const shots = garmentPhotoShots(slug, colour);
  const resolvedFill = preferredGarmentHex(COLOUR_SWATCHES, colour) || fill;

  return (
    <div className="product-gallery">
      {shots.length > 0 ? (
        shots.map((src) => (
          <GarmentPrint
            key={src}
            slug={slug}
            colour={colour}
            fill={resolvedFill}
            title={title}
            src={src}
          />
        ))
      ) : (
        <GarmentPrint slug={slug} colour={colour} fill={resolvedFill} title={title} />
      )}
      <p className="torq-caption">
        {shots.length > 0 ? `${title} · ${colour}` : `Placeholder study · ${title}`}
        {shots.length > 1 ? ` · ${shots.length} photographs` : ""}
      </p>
    </div>
  );
}
