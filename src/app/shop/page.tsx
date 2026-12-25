import Link from "next/link";
import { GarmentPrint } from "@/components/GarmentPrint";
import { formatGbp } from "@/lib/money";
import { preferredGarmentColour, preferredGarmentHex } from "@/lib/placeholders";
import { listCollections, listProducts } from "@/server/services/catalogue";

export const dynamic = "force-dynamic";

export default async function ShopPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; collection?: string; colour?: string; size?: string }>;
}) {
  const filters = await searchParams;
  const products = listProducts(filters);
  const collections = listCollections();

  return (
    <main className="shop-page">
      <p className="torq-kicker">Drop 01</p>
      <h1>Shop</h1>
      <p className="home-lead">
        Field tee photographs are owner-supplied. Pass crew still uses placeholder studies.
      </p>
      <nav className="shop-collections" aria-label="Collections">
        <Link href="/shop" aria-current={!filters.collection ? "page" : undefined}>
          Shop all
        </Link>
        {collections.map((collection) => (
          <Link
            key={collection}
            href={`/shop/${collection}`}
            aria-current={filters.collection === collection ? "page" : undefined}
          >
            {collection}
          </Link>
        ))}
      </nav>
      <form className="shop-filters" method="get">
        <label>
          Search
          <input name="q" defaultValue={filters.q ?? ""} />
        </label>
        <label>
          Collection
          <select name="collection" defaultValue={filters.collection ?? ""}>
            <option value="">All</option>
            {collections.map((collection) => (
              <option key={collection} value={collection}>
                {collection}
              </option>
            ))}
          </select>
        </label>
        <label>
          Colour
          <select name="colour" defaultValue={filters.colour ?? ""}>
            <option value="">All</option>
            <option value="sage">sage</option>
            <option value="ivory">ivory</option>
            <option value="pine">pine</option>
            <option value="white">white</option>
          </select>
        </label>
        <label>
          Size
          <select name="size" defaultValue={filters.size ?? ""}>
            <option value="">All</option>
            <option value="S">S</option>
            <option value="M">M</option>
            <option value="L">L</option>
            <option value="XL">XL</option>
          </select>
        </label>
        <button className="torq-btn torq-btn-solid" type="submit">
          Filter
        </button>
        <Link href="/shop">Clear filters</Link>
      </form>
      {products.length === 0 ? (
        <p>No garments match those filters. The next drop will appear here.</p>
      ) : (
        <div className="shop-grid">
          {products.map((product) => (
            <Link
              key={product.id}
              href={
                filters.colour
                  ? `/product/${product.slug}?colour=${encodeURIComponent(filters.colour)}`
                  : `/product/${product.slug}`
              }
              className="product-card"
            >
              <GarmentPrint
                fill={preferredGarmentHex(product.colours, filters.colour, product.slug)}
                slug={product.slug}
                colour={preferredGarmentColour(product.colours, filters.colour, product.slug)}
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
