"use client";

export default function AdvertiseError({
  reset,
}: {
  error: Error;
  reset: () => void;
}) {
  return (
    <main className="advertise-page">
      <h1>Advertise with TORQ</h1>
      <p>The media kit could not be loaded. The enquiry form stays available after retry.</p>
      <button type="button" onClick={reset}>
        Retry
      </button>
    </main>
  );
}
