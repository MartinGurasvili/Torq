"use client";

export default function JournalError({
  reset,
}: {
  error: Error;
  reset: () => void;
}) {
  return (
    <div className="journal-page">
      <div className="editorial-wrap">
        <h1 className="editorial-title">Journal unavailable</h1>
        <button className="torq-btn" type="button" onClick={reset}>
          Retry
        </button>
      </div>
    </div>
  );
}
