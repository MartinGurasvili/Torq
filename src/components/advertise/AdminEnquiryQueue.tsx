import Link from "next/link";
import type { EnquiryAdminListItem } from "@/contracts/audience";
import { placementLabel } from "@/server/services/enquiries/catalog";
import styles from "./AdminEnquiryQueue.module.css";

export function AdminEnquiryQueue({
  items,
}: {
  items: EnquiryAdminListItem[];
}) {
  if (items.length === 0) {
    return (
      <p className={styles.empty}>No partnerships enquiries in this queue.</p>
    );
  }

  return (
    <ul className={styles.list}>
      {items.map((item) => (
        <li key={item.id} className={styles.item}>
          <Link href={`/admin/enquiries/${item.id}`}>
            <strong>{item.company}</strong>
            <span>{item.state}</span>
            <span>{item.createdAt}</span>
            <span>
              {item.placementIds.map((id) => placementLabel(id)).join(", ")}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
