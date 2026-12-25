import { garmentImageAlt, garmentPlaceholderSrc } from "@/lib/placeholders";

export function GarmentPrint({
  slug = "field-tee",
  colour = "sage",
  title = "Sample garment",
  src,
}: {
  fill?: string;
  slug?: string;
  colour?: string;
  title?: string;
  src?: string;
}) {
  const imageSrc = src ?? garmentPlaceholderSrc(slug, colour);
  return (
    <figure className="torq-print garment-print">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={imageSrc}
        alt={garmentImageAlt(slug, title, colour)}
        width={1024}
        height={1024}
        style={{ background: "var(--torq-ivory)" }}
      />
    </figure>
  );
}
