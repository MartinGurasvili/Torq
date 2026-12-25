import type { VariantLookup } from "@/contracts/checkout";
import { compareSizes } from "@/lib/sizes";
import { getLocalDb } from "@/server/adapters/local/db";

type VariantRow = {
  variant_id: string;
  product_id: string;
  product_slug: string;
  title: string;
  sku: string;
  colour: string;
  colour_hex: string;
  size: string;
  price_minor: number;
  stock: number;
  sale: number;
  gift: number;
  store: string | null;
  variant_ref: string | null;
  supplier_design: string | null;
  supplier_variant: string | null;
  mapping_state: string | null;
  collection: string;
  description: string;
  fit: string;
  materials: string;
  care: string;
  delivery: string;
  featured: number;
};

export type ProductCard = {
  id: string;
  slug: string;
  title: string;
  collection: string;
  featured: boolean;
  priceMinor: number;
  currency: "GBP";
  colours: Array<{ colour: string; hex: string }>;
};

export type ProductDetail = ProductCard & {
  description: string;
  fit: string;
  materials: string;
  care: string;
  delivery: string;
  variants: Array<VariantLookup & { colourHex: string }>;
};

const VARIANT_SQL = `
SELECT
  v.id AS variant_id,
  v.product_id,
  p.slug AS product_slug,
  p.title,
  v.sku,
  v.colour,
  v.colour_hex,
  v.size,
  v.price_minor,
  v.stock,
  v.sale,
  v.gift,
  l.store,
  l.variant_ref,
  l.supplier_design,
  l.supplier_variant,
  l.state AS mapping_state,
  p.collection,
  p.description,
  p.fit,
  p.materials,
  p.care,
  p.delivery,
  p.featured
FROM variants v
JOIN products p ON p.id = v.product_id
LEFT JOIN variant_links l ON l.variant_id = v.id
WHERE p.published = 1
`;

function mapVariant(row: VariantRow): VariantLookup & { colourHex: string } {
  const mappingState =
    row.mapping_state === "mapped" || row.mapping_state === "conflict"
      ? row.mapping_state
      : "unmapped";
  return {
    variantId: row.variant_id,
    productId: row.product_id,
    productSlug: row.product_slug,
    title: row.title,
    sku: row.sku,
    colour: row.colour,
    colourHex: row.colour_hex,
    size: row.size,
    priceMinor: row.price_minor,
    currency: "GBP",
    stock: row.stock,
    available: row.stock > 0,
    sale: row.sale === 1,
    gift: row.gift === 1,
    mapping: {
      store: "local",
      variantRef: row.variant_ref ?? row.variant_id,
      sku: row.sku,
      supplierDesign: row.supplier_design,
      supplierVariant: row.supplier_variant,
      state: mappingState,
    },
  };
}

export function getVariantById(variantId: string): VariantLookup | null {
  const row = getLocalDb()
    .prepare(`${VARIANT_SQL} AND v.id = ?`)
    .get(variantId) as VariantRow | undefined;
  return row ? mapVariant(row) : null;
}

export function getVariantBySku(sku: string): VariantLookup | null {
  const row = getLocalDb()
    .prepare(`${VARIANT_SQL} AND v.sku = ?`)
    .get(sku) as VariantRow | undefined;
  return row ? mapVariant(row) : null;
}

export function listPublishedVariants(): VariantLookup[] {
  const rows = getLocalDb().prepare(`${VARIANT_SQL} ORDER BY p.slug, v.colour, v.size`).all() as VariantRow[];
  return rows.map(mapVariant);
}

export function listProducts(filters?: {
  q?: string;
  collection?: string;
  colour?: string;
  size?: string;
}): ProductCard[] {
  const products = getLocalDb()
    .prepare(`SELECT id, slug, title, collection, featured FROM products WHERE published = 1 ORDER BY featured DESC, title`)
    .all() as Array<{
    id: string;
    slug: string;
    title: string;
    collection: string;
    featured: number;
  }>;

  return products
    .map((product) => {
      const variants = (
        getLocalDb()
          .prepare(`${VARIANT_SQL} AND p.id = ?`)
          .all(product.id) as VariantRow[]
      ).map(mapVariant)
        .sort((a, b) => a.colour.localeCompare(b.colour) || compareSizes(a.size, b.size));
      const colours = Array.from(
        new Map(variants.map((variant) => [variant.colour, { colour: variant.colour, hex: variant.colourHex }])).values(),
      );
      const priceMinor = Math.min(...variants.map((variant) => variant.priceMinor));
      return {
        id: product.id,
        slug: product.slug,
        title: product.title,
        collection: product.collection,
        featured: product.featured === 1,
        priceMinor,
        currency: "GBP" as const,
        colours,
        variants,
      };
    })
    .filter((product) => {
      if (filters?.collection && product.collection !== filters.collection) {
        return false;
      }
      if (filters?.q) {
        const q = filters.q.toLowerCase();
        if (!product.title.toLowerCase().includes(q) && !product.slug.includes(q)) {
          return false;
        }
      }
      if (filters?.colour && !product.variants.some((variant) => variant.colour === filters.colour)) {
        return false;
      }
      if (filters?.size && !product.variants.some((variant) => variant.size === filters.size && variant.available)) {
        return false;
      }
      return true;
    })
    .map((product) => ({
      id: product.id,
      slug: product.slug,
      title: product.title,
      collection: product.collection,
      featured: product.featured,
      priceMinor: product.priceMinor,
      currency: product.currency,
      colours: product.colours,
    }));
}

export function getProductBySlug(slug: string): ProductDetail | null {
  const product = getLocalDb()
    .prepare(
      `SELECT id, slug, title, collection, description, fit, materials, care, delivery, featured
       FROM products WHERE slug = ? AND published = 1`,
    )
    .get(slug) as
    | {
        id: string;
        slug: string;
        title: string;
        collection: string;
        description: string;
        fit: string;
        materials: string;
        care: string;
        delivery: string;
        featured: number;
      }
    | undefined;
  if (!product) {
    return null;
  }
  const variants = (
    getLocalDb()
      .prepare(`${VARIANT_SQL} AND p.id = ?`)
      .all(product.id) as VariantRow[]
  )
    .map(mapVariant)
    .sort((a, b) => a.colour.localeCompare(b.colour) || compareSizes(a.size, b.size));
  return {
    id: product.id,
    slug: product.slug,
    title: product.title,
    collection: product.collection,
    featured: product.featured === 1,
    priceMinor: Math.min(...variants.map((variant) => variant.priceMinor)),
    currency: "GBP",
    colours: Array.from(
      new Map(variants.map((variant) => [variant.colour, { colour: variant.colour, hex: variant.colourHex }])).values(),
    ),
    description: product.description,
    fit: product.fit,
    materials: product.materials,
    care: product.care,
    delivery: product.delivery,
    variants,
  };
}

export function listCollections(): string[] {
  const rows = getLocalDb()
    .prepare(`SELECT DISTINCT collection FROM products WHERE published = 1 ORDER BY collection`)
    .all() as Array<{ collection: string }>;
  return rows.map((row) => row.collection);
}
