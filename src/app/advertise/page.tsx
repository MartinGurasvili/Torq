import { KitHero } from "@/components/advertise/KitHero";
import { AudiencePanel } from "@/components/advertise/AudiencePanel";
import { Offerings } from "@/components/advertise/Offerings";
import { EnquiryForm } from "@/components/advertise/EnquiryForm";
import { isEnquiryPlacementId } from "@/server/services/enquiries/catalog";
import {
  loadAudienceProjection,
  parseAudienceDays,
  parseFixtureScenario,
} from "@/server/services/enquiries/audience";
import { fixturesAllowed } from "@/server/services/enquiries/config";
import styles from "./advertise.module.css";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function AdvertisePage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const params = await searchParams;
  const days = parseAudienceDays(first(params.days));
  const fixture = parseFixtureScenario(first(params.fixture));
  const placementRaw = first(params.placement);
  const placement =
    placementRaw && isEnquiryPlacementId(placementRaw)
      ? placementRaw
      : undefined;
  const projection = await loadAudienceProjection(days, fixture);

  return (
    <main className={`${styles.page} advertise-page`}>
      <div className={styles.lead}>
        <div className={styles.leadMain}>
          <KitHero />
          <header className={styles.intro}>
            <h1>Advertise with TORQ</h1>
            <p>
              For automotive, fashion and lifestyle partners: tell us what you
              want to launch.
            </p>
            <a className={styles.jump} href="#enquiry">
              Send an enquiry
            </a>
          </header>
        </div>
        <AudiencePanel projection={projection} />
      </div>
      {fixturesAllowed() ? (
        <p className={styles.dev}>
          Development scenarios:{" "}
          <a href="/advertise?fixture=success">success</a>
          {" · "}
          <a href="/advertise?fixture=partial">partial</a>
          {" · "}
          <a href="/advertise?fixture=zero">zero</a>
          {" · "}
          <a href="/advertise?days=30">disconnected default</a>
        </p>
      ) : null}
      <Offerings selected={placement} />
      <section id="enquiry" className={styles.enquiry}>
        <h2>Send a brief</h2>
        <EnquiryForm initialPlacement={placement} />
      </section>
    </main>
  );
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}
