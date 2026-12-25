"use client";

import { FormEvent, useState } from "react";
import type {
  EnquiryAdminRecord,
  EnquiryState,
} from "@/contracts/audience";
import { canTransition, placementLabel } from "@/server/services/enquiries/catalog";
import styles from "./AdminEnquiryDetail.module.css";

const NEXT: EnquiryState[] = ["contacted", "won", "closed"];

export function AdminEnquiryDetail({
  enquiry,
  history,
}: {
  enquiry: EnquiryAdminRecord;
  history: Array<{
    fromState: EnquiryState | null;
    toState: EnquiryState;
    actor: string;
    at: string;
    revision: number;
  }>;
}) {
  const [record, setRecord] = useState(enquiry);
  const [message, setMessage] = useState("");

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const state = String(data.get("state") ?? "") as EnquiryState;
    const response = await fetch(`/api/v1/admin/enquiries/${record.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ state, revision: record.revision }),
    });
    const json = (await response.json()) as {
      data?: EnquiryAdminRecord;
      error?: { message?: string };
    };
    if (!response.ok || !json.data) {
      setMessage(json.error?.message ?? "The status could not be updated.");
      return;
    }
    setRecord(json.data);
    setMessage("Status updated.");
  }

  return (
    <article className={styles.detail}>
      <h1>{record.company}</h1>
      <p>
        {record.name} · {record.email}
      </p>
      <p>Status: {record.state}</p>
      <p>
        Placements:{" "}
        {record.placementIds.map((id) => placementLabel(id)).join(", ")}
      </p>
      <p>Channels: {record.channels.join(", ")}</p>
      <p>
        Budget:{" "}
        {record.budgetPence === null
          ? "Not given"
          : `£${(record.budgetPence / 100).toFixed(2)}`}
      </p>
      <p>
        Dates:{" "}
        {record.dates === null
          ? "Not given"
          : record.dates.flexible
            ? "Flexible"
            : `${record.dates.start} to ${record.dates.end}`}
      </p>
      <p className={styles.brief}>{record.brief}</p>
      <form className={styles.form} onSubmit={onSubmit}>
        <label>
          Update status
          <select name="state" defaultValue="">
            <option value="" disabled>
              Choose
            </option>
            {NEXT.filter((state) => canTransition(record.state, state)).map(
              (state) => (
                <option key={state} value={state}>
                  {state}
                </option>
              ),
            )}
          </select>
        </label>
        <button type="submit">Save status</button>
      </form>
      {message ? <p role="status">{message}</p> : null}
      <ol className={styles.history}>
        {history.map((event) => (
          <li key={`${event.revision}-${event.at}`}>
            {event.at}: {event.fromState ?? "created"} → {event.toState}
          </li>
        ))}
      </ol>
    </article>
  );
}
