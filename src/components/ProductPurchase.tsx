"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useState } from "react";
import { formatGbp } from "@/lib/money";
import { saveReturnState } from "@/lib/return-state";
import { sortBySize } from "@/lib/sizes";
import type { ProductDetail } from "@/server/services/catalogue";

export function ProductPurchase({
  product,
  initialColour,
  initialSize,
}: {
  product: ProductDetail;
  initialColour?: string;
  initialSize?: string;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const fallbackColour =
    product.slug === "field-tee"
      ? (product.colours.find((item) => item.colour === "pine")?.colour ??
        product.colours[0]?.colour ??
        "pine")
      : (product.colours.find((item) => item.colour === "sage")?.colour ??
        product.colours[0]?.colour ??
        "sage");
  const [colour, setColour] = useState(searchParams.get("colour") ?? initialColour ?? fallbackColour);
  const sizesFor = (nextColour: string) =>
    sortBySize(product.variants.filter((variant) => variant.colour === nextColour));
  const [size, setSize] = useState(() => {
    const sizes = sizesFor(searchParams.get("colour") ?? initialColour ?? fallbackColour);
    return (
      searchParams.get("size") ??
      initialSize ??
      sizes.find((variant) => variant.size === "M" && variant.available)?.size ??
      sizes.find((variant) => variant.available)?.size ??
      sizes[0]?.size ??
      "M"
    );
  });
  const sizes = sizesFor(colour);
  const selected = product.variants.find((variant) => variant.colour === colour && variant.size === size);
  const [status, setStatus] = useState<string | null>(null);

  function writeSelection(nextColour: string, nextSize: string) {
    setColour(nextColour);
    setSize(nextSize);
    const params = new URLSearchParams(window.location.search);
    params.set("colour", nextColour);
    params.set("size", nextSize);
    window.history.replaceState(window.history.state, "", `${pathname}?${params.toString()}`);
    window.dispatchEvent(new Event("torq-product-selection"));
  }

  function remember() {
    saveReturnState({
      path: `/product/${product.slug}`,
      colour,
      size,
      scrollY: window.scrollY,
      focusId: "add-to-bag",
    });
    writeSelection(colour, size);
  }

  async function add() {
    if (!selected) {
      return;
    }
    const response = await fetch("/api/v1/bag/lines", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ variantId: selected.variantId, quantity: 1 }),
    });
    setStatus(response.ok ? "Added to bag." : "That variant is unavailable.");
  }

  return (
    <div className="garment-panel">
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
              const nextSizes = sizesFor(item.colour);
              const nextSize = nextSizes.some((variant) => variant.size === size && variant.available)
                ? size
                : (nextSizes.find((variant) => variant.available)?.size ?? nextSizes[0]?.size ?? "M");
              writeSelection(item.colour, nextSize);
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
            onClick={() => writeSelection(colour, variant.size)}
          >
            {variant.size}
            {!variant.available ? " · sold out" : ""}
          </button>
        ))}
      </div>
      {!selected?.available ? <p>This size is sold out. Choose another size or colour.</p> : null}
      <button
        id="add-to-bag"
        type="button"
        className="torq-btn torq-btn-solid"
        onClick={add}
        disabled={!selected?.available}
      >
        Add to bag
      </button>
      <Link className="torq-btn torq-btn-sage" href="/expedition" prefetch={false} onClick={remember}>
        Drive to earn
      </Link>
      {status ? <p role="status">{status}</p> : null}
    </div>
  );
}
