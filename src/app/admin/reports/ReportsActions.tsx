"use client";

import { useState } from "react";
import styles from "./reports.module.css";

export function ReportsActions({
  windowId,
  revision,
}: {
  windowId: string;
  revision: number;
}) {
  const [message, setMessage] = useState<string | null>(null);

  async function run(action: "approve" | "hide" | "correct" | "delete") {
    setMessage(null);
    const reason =
      action === "correct" ? window.prompt("Correction reason") ?? "" : undefined;
    const response = await fetch(`/api/v1/admin/reports/${windowId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action,
        revision,
        reason,
        value: action === "correct" ? 0 : undefined,
      }),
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
      <div className={styles.actions}>
        <button type="button" onClick={() => void run("approve")}>
          Approve
        </button>
        <button type="button" onClick={() => void run("hide")}>
          Hide
        </button>
        <button type="button" onClick={() => void run("correct")}>
          Correct
        </button>
        <button type="button" onClick={() => void run("delete")}>
          Delete
        </button>
      </div>
      {message ? <p role="alert">{message}</p> : null}
    </div>
  );
}

export function ConnectionActions({ platform }: { platform: string }) {
  const [message, setMessage] = useState<string | null>(null);

  async function run(action: "refresh" | "disconnect") {
    setMessage(null);
    const response = await fetch(`/api/v1/admin/connections/${platform}`, {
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
      <div className={styles.actions}>
        <button type="button" onClick={() => void run("refresh")}>
          Refresh
        </button>
        <button type="button" onClick={() => void run("disconnect")}>
          Disconnect
        </button>
      </div>
      {message ? <p role="alert">{message}</p> : null}
    </div>
  );
}

export function ImportForm() {
  const [message, setMessage] = useState<string | null>(null);

  async function onSubmit(formData: FormData) {
    setMessage(null);
    const body = String(formData.get("body") ?? "");
    const preview = await fetch("/api/v1/admin/imports", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "preview", body }),
    });
    const previewPayload = (await preview.json()) as {
      data?: { id: string };
      error?: { message: string };
    };
    if (!preview.ok || !previewPayload.data) {
      setMessage(previewPayload.error?.message ?? "Import preview failed.");
      return;
    }
    const reason = String(formData.get("reason") ?? "");
    const commit = await fetch("/api/v1/admin/imports", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "commit",
        importId: previewPayload.data.id,
        reason,
        days: 30,
      }),
    });
    const commitPayload = (await commit.json()) as {
      error?: { message: string };
    };
    if (!commit.ok) {
      setMessage(commitPayload.error?.message ?? "Import commit failed.");
      return;
    }
    window.location.reload();
  }

  return (
    <form className={styles.form} action={onSubmit}>
      <label>
        Native report
        <textarea name="body" rows={6} required />
      </label>
      <label>
        Review reason
        <input name="reason" required />
      </label>
      <button type="submit">Preview and commit</button>
      {message ? <p role="alert">{message}</p> : null}
    </form>
  );
}
