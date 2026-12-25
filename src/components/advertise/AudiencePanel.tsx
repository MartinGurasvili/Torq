"use client";

import { useId, useState } from "react";
import type { AudienceProjection, AudienceRow } from "@/contracts/audience";
import styles from "./AudiencePanel.module.css";

const PLATFORM_LABEL: Record<AudienceRow["platform"], string> = {
  instagram: "Instagram",
  tiktok: "TikTok",
  youtube: "YouTube",
  threads: "Threads",
};

export function AudiencePanel({
  projection,
}: {
  projection: AudienceProjection;
}) {
  return (
    <section className={styles.panel} aria-labelledby="audience-heading">
      <div className={styles.headingRow}>
        <h2 id="audience-heading">Audience</h2>
        <PeriodSwitch projection={projection} />
      </div>
      {projection.fixture && projection.fixtureLabel ? (
        <p className={styles.fixture} role="status">
          {projection.fixtureLabel}
        </p>
      ) : null}
      <ul className={styles.rows}>
        {projection.rows.map((row) => (
          <AudienceRowItem key={row.platform} row={row} />
        ))}
      </ul>
      {projection.combined ? (
        <p className={styles.combined}>
          Combined platform views: {projection.combined.views.toLocaleString("en-GB")}{" "}
          for {projection.combined.period.start} to {projection.combined.period.end}{" "}
          ({projection.combined.zone}). {projection.combined.note}
        </p>
      ) : (
        <p className={styles.note}>
          No combined figure. Individual rows stay visible when a total cannot be
          published.
        </p>
      )}
      <aside className={styles.website} aria-labelledby="website-views-heading">
        <h3 id="website-views-heading">Website page views</h3>
        <p>
          {projection.website.views === null
            ? projection.website.status
            : projection.website.views.toLocaleString("en-GB")}
        </p>
        <p className={styles.note}>{projection.website.note}</p>
      </aside>
    </section>
  );
}

function PeriodSwitch({ projection }: { projection: AudienceProjection }) {
  return (
    <div className={styles.periods} role="group" aria-label="Reporting period">
      {([7, 30, 90] as const).map((days) => {
        const unsupported = projection.unsupportedDays.find(
          (item) => item.days === days,
        );
        const selected = projection.days === days;
        if (unsupported) {
          return (
            <button
              key={days}
              type="button"
              className={styles.period}
              disabled
              title={unsupported.reason}
            >
              {days} days
            </button>
          );
        }
        return (
          <a
            key={days}
            className={selected ? styles.periodActive : styles.period}
            href={`/advertise?days=${days}`}
            aria-current={selected ? "true" : undefined}
          >
            {days} days
          </a>
        );
      })}
    </div>
  );
}

function AudienceRowItem({ row }: { row: AudienceRow }) {
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  const viewsLabel =
    row.views === null
      ? row.statusLabel
      : row.views.toLocaleString("en-GB");

  return (
    <li className={styles.row}>
      <div className={styles.rowMain}>
        <strong>{PLATFORM_LABEL[row.platform]}</strong>
        <span className={styles.views}>{viewsLabel}</span>
        <button
          type="button"
          className={styles.toggle}
          aria-expanded={open}
          aria-controls={detailsId}
          onClick={() => setOpen((value) => !value)}
        >
          {open ? "Hide details" : "Details"}
        </button>
      </div>
      {open ? (
        <dl id={detailsId} className={styles.details}>
          <div>
            <dt>Definition</dt>
            <dd>{row.definition}</dd>
          </div>
          <div>
            <dt>Source</dt>
            <dd>{row.source}</dd>
          </div>
          <div>
            <dt>Period</dt>
            <dd>
              {row.period
                ? `${row.period.start} to ${row.period.end} (${row.zone ?? "zone unavailable"})`
                : "Unavailable"}
            </dd>
          </div>
          <div>
            <dt>Followers or subscribers</dt>
            <dd>
              {row.audience === null
                ? "Unavailable"
                : `${row.audience.toLocaleString("en-GB")}${
                    row.audienceAsOf ? ` · snapshot ${row.audienceAsOf}` : ""
                  }`}
            </dd>
          </div>
          <div>
            <dt>Last successful update</dt>
            <dd>{row.lastSuccess ?? "Unavailable"}</dd>
          </div>
          <div>
            <dt>Status</dt>
            <dd>{row.statusLabel}</dd>
          </div>
          {row.missing.length > 0 ? (
            <div>
              <dt>Missing</dt>
              <dd>{row.missing.join(", ")}</dd>
            </div>
          ) : null}
        </dl>
      ) : null}
    </li>
  );
}
