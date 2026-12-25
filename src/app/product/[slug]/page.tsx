import { Suspense } from "react";
import { notFound } from "next/navigation";
import { ProductPrint } from "@/components/ProductPrint";
import { ProductPurchase } from "@/components/ProductPurchase";
import { ReturnRestorer } from "@/components/ReturnRestorer";
import { preferredGarmentColour } from "@/lib/placeholders";
import { getProductBySlug } from "@/server/services/catalogue";

export const dynamic = "force-dynamic";

export default async function ProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ colour?: string; size?: string }>;
}) {
  const { slug } = await params;
  const query = await searchParams;
  const product = getProductBySlug(slug);
  if (!product) {
    notFound();
  }
  const selectedColour = preferredGarmentColour(product.colours, query.colour, product.slug);
  const colour =
    product.variants.find((variant) => variant.colour === selectedColour) ?? product.variants[0];

  return (
    <main className="product-page">
      <ReturnRestorer path={`/product/${slug}`} />
      <Suspense fallback={<p>Loading the sample garment.</p>}>
        <ProductPrint
          slug={product.slug}
          title={product.title}
          fallbackColour={colour?.colour ?? "sage"}
          fill={colour?.colourHex ?? "#536653"}
        />
      </Suspense>
      <div className="garment-panel product-buy">
        <p className="torq-kicker">{product.collection}</p>
        <h1>{product.title}</h1>
        <p>{product.description}</p>
        <Suspense fallback={<p>Loading purchase controls.</p>}>
          <ProductPurchase product={product} initialColour={query.colour} initialSize={query.size} />
        </Suspense>
        <h2>Fit</h2>
        <p>{product.fit}</p>
        <h2>Materials</h2>
        <p>{product.materials}</p>
        <h2>Care</h2>
        <p>{product.care}</p>
        <h2>Delivery</h2>
        <p>{product.delivery}</p>
      </div>
    </main>
  );
}
