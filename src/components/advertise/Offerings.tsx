import { ENQUIRY_PLACEMENTS } from "@/server/services/enquiries/catalog";
import type { EnquiryPlacementId } from "@/contracts/audience";
import styles from "./Offerings.module.css";

export function Offerings({
  selected,
}: {
  selected?: EnquiryPlacementId;
}) {
  return (
    <section className={styles.section} aria-labelledby="offerings-heading">
      <h2 id="offerings-heading">Placements</h2>
      <p>
        Choose any combination. Channel and format stay separate. Paid work is
        labelled Sponsored at first exposure. Examples appear only with approval.
      </p>
      <ul className={styles.list}>
        {ENQUIRY_PLACEMENTS.map((placement) => (
          <li key={placement.id} className={styles.item}>
            <h3>{placement.label}</h3>
            <p>{placement.summary}</p>
            <a href={`/advertise?placement=${placement.id}#enquiry`}>
              {selected === placement.id
                ? "Selected for this brief"
                : "Use in enquiry"}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
