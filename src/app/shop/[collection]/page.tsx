import Link from "next/link";
import { GarmentPrint } from "@/components/GarmentPrint";
import { formatGbp } from "@/lib/money";
import { preferredGarmentColour, preferredGarmentHex } from "@/lib/placeholders";
import { listProducts } from "@/server/services/catalogue";

export const dynamic = "force-dynamic";

export default async function CollectionPage({ params }: { params: Promise<{ collection: string }> }) {
  const { collection } = await params;
  const products = listProducts({ collection });
  return (
    <main className="shop-page">
      <p className="torq-kicker">Collection</p>
      <h1>{collection}</h1>
      {products.length === 0 ? (
        <p>
          No garments in this collection. <Link href="/shop">Back to shop</Link>
        </p>
      ) : (
        <div className="shop-grid">
          {products.map((product) => (
            <Link key={product.id} href={`/product/${product.slug}`} className="product-card">
              <GarmentPrint
                fill={preferredGarmentHex(product.colours, undefined, product.slug)}
                slug={product.slug}
                colour={preferredGarmentColour(product.colours, undefined, product.slug)}
                title={product.title}
              />
              <span className="product-card-title">{product.title}</span>
              <span className="torq-mono">{formatGbp(product.priceMinor)}</span>
            </Link>
          ))}
        </div>
      )}
    </main>
  );
}
