import Link from "next/link";
import { EditorialFrame } from "@/components/editorial/EditorialFrame";
import { TorqLogo } from "@/components/TorqLogo";
import { OriginalDiagram } from "@/components/editorial/OriginalDiagram";
import { listPublishedPrints } from "@/server/services/editorial";

export const dynamic = "force-dynamic";

export default function ArchivePage() {
  const prints = listPublishedPrints();
  return (
    <EditorialFrame pageClass="archive-page">
      <p className="editorial-kicker">Archive</p>
      <h1 className="editorial-title">Prints from placeholder studies</h1>
      <p className="editorial-copy">
        These frames are placeholder studies. Named cars from public references
        stay unpublished until a complete rights record exists.
      </p>
      {prints.length === 0 ? (
        <p className="editorial-copy">No published prints yet. Check back after the next review.</p>
      ) : (
        <div className="archive-grid">
          {prints.map((print) => (
            <Link
              key={print.slug}
              href={`/archive/${print.slug}`}
              className="archive-card"
            >
              <div className="archive-print">
                <OriginalDiagram id={print.diagramId} title={print.alt} />
              </div>
              <p className="torq-caption">
                <i>{print.caption}</i>
                <TorqLogo className="torq-caption-logo" />
              </p>
            </Link>
          ))}
        </div>
      )}
    </EditorialFrame>
  );
}
