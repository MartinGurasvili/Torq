"use client";

export default function ArchiveError({
  reset,
}: {
  error: Error;
  reset: () => void;
}) {
  return (
    <div className="archive-page">
      <div className="editorial-wrap">
        <h1 className="editorial-title">Archive unavailable</h1>
        <p className="editorial-copy">
          The prints could not be loaded. You can retry without leaving this page.
        </p>
        <button className="torq-btn" type="button" onClick={reset}>
          Retry
        </button>
      </div>
    </div>
  );
}
