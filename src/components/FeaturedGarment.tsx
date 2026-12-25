"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { GarmentPrint } from "@/components/GarmentPrint";
import { garmentPhotoShots } from "@/lib/placeholders";
import { formatGbp } from "@/lib/money";
import { sortBySize } from "@/lib/sizes";
import type { ProductDetail } from "@/server/services/catalogue";

export function FeaturedGarment({ product }: { product: ProductDetail }) {
  const [colour, setColour] = useState(
    product.slug === "field-tee"
      ? (product.colours.find((item) => item.colour === "pine")?.colour ?? product.colours[0]?.colour ?? "pine")
      : (product.colours.find((item) => item.colour === "sage")?.colour ?? product.colours[0]?.colour ?? "sage"),
  );
  const sizes = sortBySize(product.variants.filter((variant) => variant.colour === colour));
  const [size, setSize] = useState(
    sizes.find((variant) => variant.size === "M" && variant.available)?.size ??
      sizes.find((variant) => variant.available)?.size ??
      "M",
  );
  const selected = useMemo(
    () => product.variants.find((variant) => variant.colour === colour && variant.size === size),
    [product.variants, colour, size],
  );
  const [status, setStatus] = useState<string | null>(null);

  async function add() {
    if (!selected) {
      return;
    }
    const response = await fetch("/api/v1/bag/lines", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ variantId: selected.variantId, quantity: 1 }),
    });
    setStatus(response.ok ? "Added to bag." : "Could not add that size.");
  }

  return (
    <section className="garment-panel home-garment" aria-labelledby="featured-garment">
      <GarmentPrint
        fill={selected?.colourHex ?? "#536653"}
        slug={product.slug}
        colour={colour}
        title={product.title}
      />
      <div className="home-garment-copy">
        <p className="torq-kicker">
          {garmentPhotoShots(product.slug, colour).length > 0
            ? "Owner-supplied photograph · Drop 01"
            : "Placeholder study · Drop 01"}
        </p>
        <h2 id="featured-garment">{product.title}</h2>
        <p className="torq-mono">{formatGbp(selected?.priceMinor ?? product.priceMinor)}</p>
        <div className="product-swatches" role="list" aria-label="Colour">
          {product.colours.map((item) => (
            <button
              key={item.colour}
              type="button"
              className="product-swatch"
              style={{ background: item.hex }}
              aria-label={item.colour}
              aria-pressed={colour === item.colour}
              onClick={() => {
                setColour(item.colour);
                const nextSizes = sortBySize(product.variants.filter((variant) => variant.colour === item.colour));
                if (!nextSizes.some((variant) => variant.size === size && variant.available)) {
                  setSize(nextSizes.find((variant) => variant.available)?.size ?? nextSizes[0]?.size ?? "M");
                }
              }}
            />
          ))}
        </div>
        <p className="torq-caption">Selected colour · {colour}</p>
        <div className="product-sizes">
          {sizes.map((variant) => (
            <button
              key={variant.variantId}
              type="button"
              className="torq-btn"
              disabled={!variant.available}
              aria-pressed={size === variant.size}
              onClick={() => setSize(variant.size)}
            >
              {variant.size}
              {!variant.available ? " · sold out" : ""}
            </button>
          ))}
        </div>
        <button type="button" className="torq-btn torq-btn-solid" onClick={add} disabled={!selected?.available}>
          Add to bag
        </button>
        <Link href={`/product/${product.slug}?colour=${colour}&size=${size}`}>View garment</Link>
        {status ? <p role="status">{status}</p> : null}
      </div>
    </section>
  );
}
