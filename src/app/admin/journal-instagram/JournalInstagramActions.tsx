"use client";

import { useState } from "react";

export function JournalInstagramActions() {
  const [message, setMessage] = useState<string | null>(null);

  async function run(action: "refresh" | "disconnect") {
    setMessage(null);
    const response = await fetch("/api/v1/admin/journal-instagram", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    const payload = (await response.json()) as {
      error?: { message: string };
    };
    if (!response.ok) {
      setMessage(payload.error?.message ?? "The action failed.");
      return;
    }
    window.location.reload();
  }

  return (
    <div>
      <p>
        <button type="button" onClick={() => void run("refresh")}>
          Refresh
        </button>{" "}
        <button type="button" onClick={() => void run("disconnect")}>
          Disconnect
        </button>
      </p>
      {message ? <p role="alert">{message}</p> : null}
    </div>
  );
}
