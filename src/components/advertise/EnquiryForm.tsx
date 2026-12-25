"use client";

import { FormEvent, useRef, useState } from "react";
import type {
  EnquiryChannel,
  EnquiryPlacementId,
} from "@/contracts/audience";
import {
  ENQUIRY_CHANNELS,
  ENQUIRY_PLACEMENTS,
} from "@/server/services/enquiries/catalog";
import styles from "./EnquiryForm.module.css";

type FormState = {
  name: string;
  email: string;
  company: string;
  channels: EnquiryChannel[];
  placementIds: EnquiryPlacementId[];
  brief: string;
  budget: string;
  flexible: boolean;
  start: string;
  end: string;
  website: string;
};

const EMPTY: FormState = {
  name: "",
  email: "",
  company: "",
  channels: [],
  placementIds: [],
  brief: "",
  budget: "",
  flexible: true,
  start: "",
  end: "",
  website: "",
};

export function EnquiryForm({
  initialPlacement,
}: {
  initialPlacement?: EnquiryPlacementId;
}) {
  const [form, setForm] = useState<FormState>({
    ...EMPTY,
    placementIds: initialPlacement ? [initialPlacement] : [],
  });
  const [fields, setFields] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<
    "idle" | "sending" | "offline" | "error" | "receipt"
  >("idle");
  const [message, setMessage] = useState("");
  const [receipt, setReceipt] = useState<string | null>(null);
  const idempotencyKey = useRef(createKey());
  const summaryRef = useRef<HTMLDivElement>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatus("sending");
    setMessage("");
    setFields({});

    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setStatus("offline");
      setMessage("You appear to be offline. The brief is still on this page. Retry when connected.");
      return;
    }

    const submitted = readEnquiryForm(event.currentTarget, form);
    const submittedBudget = parseBudget(submitted.budget);
    const payload = {
      name: submitted.name,
      email: submitted.email,
      company: submitted.company,
      channels: submitted.channels,
      placementIds: submitted.placementIds,
      brief: submitted.brief,
      ...(submittedBudget !== undefined ? { budgetPence: submittedBudget } : {}),
      dates: submitted.flexible
        ? { flexible: true as const }
        : { flexible: false as const, start: submitted.start, end: submitted.end },
      website: submitted.website,
    };

    try {
      const response = await fetch("/api/v1/enquiries", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey.current,
        },
        body: JSON.stringify(payload),
      });
      const json = (await response.json()) as {
        data?: { receipt?: string };
        error?: { message?: string; fields?: Record<string, string> };
      };
      if (!response.ok || !json.data?.receipt) {
        setStatus("error");
        setFields(json.error?.fields ?? {});
        setMessage(
          json.error?.message ??
            "The enquiry could not be saved. Your draft is still here.",
        );
        queueMicrotask(() => focusFirstError(json.error?.fields));
        return;
      }
      setReceipt(json.data.receipt);
      setStatus("receipt");
      setMessage("Enquiry saved. Partnerships will review it privately.");
    } catch {
      setStatus("offline");
      setMessage(
        "The enquiry could not be sent. Your draft is still here. Retry when the connection returns.",
      );
    }
  }

  if (status === "receipt" && receipt) {
    return (
      <div className={styles.receipt} role="status" aria-live="polite">
        <h2>Brief received</h2>
        <p>{message}</p>
        <p>
          Receipt <span className={styles.mono}>{receipt}</span>
        </p>
        <p>This receipt is not a public lookup key.</p>
      </div>
    );
  }

  return (
    <form className={styles.form} onSubmit={onSubmit} noValidate>
      <div
        ref={summaryRef}
        className={styles.summary}
        role="alert"
        aria-live="assertive"
        hidden={!message}
      >
        {message}
      </div>
      <label className={styles.field}>
        Name
        <input
          name="name"
          autoComplete="name"
          defaultValue=""
          aria-invalid={Boolean(fields.name)}
        />
        {fields.name ? <span className={styles.error}>{fields.name}</span> : null}
      </label>
      <label className={styles.field}>
        Work email
        <input
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          defaultValue=""
          aria-invalid={Boolean(fields.email)}
        />
        {fields.email ? <span className={styles.error}>{fields.email}</span> : null}
      </label>
      <label className={styles.field}>
        Company
        <input
          name="company"
          autoComplete="organization"
          defaultValue=""
          aria-invalid={Boolean(fields.company)}
        />
        {fields.company ? (
          <span className={styles.error}>{fields.company}</span>
        ) : null}
      </label>
      <fieldset className={styles.fieldset}>
        <legend>Channels or website</legend>
        {ENQUIRY_CHANNELS.map((channel) => (
          <label key={channel.id} className={styles.check}>
            <input
              type="checkbox"
              name="channels"
              value={channel.id}
              defaultChecked={false}
            />
            {channel.label}
          </label>
        ))}
        {fields.channels ? (
          <span className={styles.error}>{fields.channels}</span>
        ) : null}
      </fieldset>
      <fieldset className={styles.fieldset}>
        <legend>Placements</legend>
        {ENQUIRY_PLACEMENTS.map((placement) => (
          <label key={placement.id} className={styles.check}>
            <input
              type="checkbox"
              name="placementIds"
              value={placement.id}
              defaultChecked={form.placementIds.includes(placement.id)}
            />
            {placement.label}
          </label>
        ))}
        {fields.placementIds ? (
          <span className={styles.error}>{fields.placementIds}</span>
        ) : null}
      </fieldset>
      <label className={styles.field}>
        Campaign brief
        <textarea
          name="brief"
          rows={6}
          defaultValue=""
          aria-invalid={Boolean(fields.brief)}
        />
        {fields.brief ? <span className={styles.error}>{fields.brief}</span> : null}
      </label>
      <label className={styles.field}>
        Budget in GBP, optional
        <input
          name="budget"
          inputMode="decimal"
          defaultValue=""
        />
      </label>
      <fieldset className={styles.fieldset}>
        <legend>Preferred dates</legend>
        <label className={styles.check}>
          <input
            type="checkbox"
            name="flexible"
            defaultChecked
            onChange={(event) =>
              setForm((current) => ({
                ...current,
                flexible: event.target.checked,
              }))
            }
          />
          Flexible
        </label>
        {form.flexible ? null : (
          <div className={styles.dates}>
            <label className={styles.field}>
              Start
              <input
                type="date"
                name="start"
                defaultValue=""
              />
            </label>
            <label className={styles.field}>
              End
              <input
                type="date"
                name="end"
                defaultValue=""
              />
            </label>
          </div>
        )}
      </fieldset>
      <div className={styles.honeypot} aria-hidden="true">
        <label>
          Website
          <input
            name="website"
            tabIndex={-1}
            autoComplete="off"
            defaultValue=""
          />
        </label>
      </div>
      <p className={styles.privacy}>
        TORQ uses this brief only to reply about a possible partnership. No
        newsletter is added. Local prototype storage stays on this machine.
        Retention review is proposed at six months, with erase or anonymise at
        twelve months after last meaningful contact, subject to owner and legal
        confirmation.
      </p>
      <button className={styles.submit} type="submit" disabled={status === "sending"}>
        {status === "sending" ? "Sending…" : "Send brief"}
      </button>
    </form>
  );
}

function readEnquiryForm(formEl: HTMLFormElement, fallback: FormState): FormState {
  const data = new FormData(formEl);
  const text = (name: string, current: string) => {
    const value = data.get(name);
    return typeof value === "string" ? value : current;
  };
  const channels = data
    .getAll("channels")
    .filter((value): value is EnquiryChannel => typeof value === "string");
  const placementIds = data
    .getAll("placementIds")
    .filter((value): value is EnquiryPlacementId => typeof value === "string");
  return {
    name: text("name", fallback.name),
    email: text("email", fallback.email),
    company: text("company", fallback.company),
    channels,
    placementIds,
    brief: text("brief", fallback.brief),
    budget: text("budget", fallback.budget),
    flexible:
      formEl.querySelector<HTMLInputElement>('input[name="flexible"]')?.checked ??
      fallback.flexible,
    start: text("start", fallback.start),
    end: text("end", fallback.end),
    website: text("website", fallback.website),
  };
}

function parseBudget(value: string): number | undefined {
  const trimmed = value.trim();
  if (!trimmed) {
    return undefined;
  }
  const pounds = Number(trimmed.replace(/£/g, ""));
  if (!Number.isFinite(pounds) || pounds < 0) {
    return undefined;
  }
  return Math.round(pounds * 100);
}

function createKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `enq-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function focusFirstError(fields?: Record<string, string>) {
  const first = fields ? Object.keys(fields)[0] : undefined;
  if (!first) {
    return;
  }
  const node = document.querySelector<HTMLElement>(`[name="${first}"]`);
  node?.focus();
}
