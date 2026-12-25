import Link from "next/link";
import { FeaturedGarment } from "@/components/FeaturedGarment";
import { GarmentPrint } from "@/components/GarmentPrint";
import { JournalInstagramSection } from "@/components/editorial/JournalInstagramSection";
import { OriginalDiagram } from "@/components/editorial/OriginalDiagram";
import { formatGbp } from "@/lib/money";
import { preferredGarmentColour, preferredGarmentHex } from "@/lib/placeholders";
import { getProductBySlug, listProducts } from "@/server/services/catalogue";
import { listPublishedArticles, listPublishedPrints } from "@/server/services/editorial";
import { getJournalInstagramPublic } from "@/server/services/journal-instagram";

export const dynamic = "force-dynamic";

async function loadAudienceStrip() {
  try {
    const reporting = await import("@/server/services/reporting");
    if (typeof reporting.getAudience === "function") {
      return await reporting.getAudience(30);
    }
  } catch {
    return null;
  }
  return null;
}

export default async function HomePage() {
  const featured = getProductBySlug("field-tee");
  const drop = listProducts({ collection: "drop-01" });
  const audience = await loadAudienceStrip();
  const latestJournal = listPublishedArticles()[0] ?? null;
  const latestPrints = listPublishedPrints().slice(0, 4);
  const instagram = getJournalInstagramPublic();

  return (
    <main className="home-page">
      <section className="home-campaign">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/placeholders/home-pass.jpg"
          alt="Placeholder study of a parked unbadged expedition vehicle on a mountain pass. Not a TORQ photograph."
          width={1600}
          height={900}
        />
        <div className="home-campaign-copy">
          <p className="torq-kicker">Available now</p>
          <h1>Drop 01</h1>
          <div className="home-actions">
            <Link className="torq-btn torq-btn-solid" href="/expedition" prefetch={false}>
              Drive to earn up to 25% off
            </Link>
            <Link className="torq-btn torq-btn-sage" href="/shop">
              Shop the drop
            </Link>
            <Link className="torq-btn torq-btn-ghost" href="/expedition/route-book">
              Earn without driving
            </Link>
          </div>
        </div>
      </section>

      {featured ? <FeaturedGarment product={featured} /> : <p>The sample garment is unavailable.</p>}

      <section className="home-section">
        <div className="home-section-head">
          <p className="torq-kicker">Current drop</p>
          <h2>Shop the garments</h2>
        </div>
        <div className="home-drop">
          {drop.map((product) => (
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
      </section>

      <section className="home-section">
        <div className="home-section-head">
          <p className="torq-kicker">Archive</p>
          <h2>Latest prints</h2>
        </div>
        <p className="home-lead">
          Placeholder studies stand in until cleared photography is supplied.{" "}
          <Link href="/archive">Open the archive</Link>
        </p>
        {latestPrints.length > 0 ? (
          <div className="home-archive">
            {latestPrints.map((print) => (
              <Link key={print.slug} href={`/archive/${print.slug}`} className="product-card">
                <div className="archive-print">
                  <OriginalDiagram id={print.diagramId} title={print.alt} />
                </div>
                <span className="product-card-title">{print.caption}</span>
              </Link>
            ))}
          </div>
        ) : null}
      </section>

      <section className="home-section home-editorial">
        <div className="home-section-head">
          <p className="torq-kicker">Journal</p>
          <h2>Stories with a clear credit</h2>
        </div>
        {latestJournal ? (
          <p className="home-lead">
            <Link href={`/journal/${latestJournal.slug}`}>{latestJournal.title}</Link>
            {" — "}
            {latestJournal.dek} <Link href="/journal">Read the journal</Link>
          </p>
        ) : (
          <p className="home-lead">
            No published stories yet. <Link href="/journal">Read the journal</Link>
          </p>
        )}
      </section>

      <section className="home-section">
        <div className="home-section-head">
          <p className="torq-kicker">Partners</p>
          <h2>Work with TORQ</h2>
        </div>
        {audience ? (
          <ul className="home-audience">
            {audience.rows.map((row) => (
              <li key={row.platform}>
                {row.platform}: {row.statusLabel}
              </li>
            ))}
          </ul>
        ) : (
          <p className="home-lead">Audience figures are unavailable until reporting is connected.</p>
        )}
        <Link className="torq-btn" href="/advertise">
          Advertise with us
        </Link>
      </section>

      <div className="home-section">
        <JournalInstagramSection projection={instagram} />
      </div>
    </main>
  );
}
