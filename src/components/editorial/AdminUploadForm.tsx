"use client";

import { FormEvent, useState } from "react";

export function AdminUploadForm() {
  const [status, setStatus] = useState<string>("Choose a file or use the camera.");
  const [pending, setPending] = useState(false);

  async function upload(file: File) {
    setPending(true);
    setStatus("Starting upload…");
    const start = await fetch("/api/v1/admin/assets/start", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        originalName: file.name,
        mime: file.type || "application/octet-stream",
        byteSize: file.size,
      }),
    });
    if (!start.ok) {
      setPending(false);
      setStatus("Upload was rejected before transfer.");
      return;
    }
    const started = (await start.json()) as {
      data: { intentId: string; uploadPath: string };
    };
    setStatus("Uploading…");
    const put = await fetch(started.data.uploadPath, {
      method: "PUT",
      headers: { "content-type": "application/octet-stream" },
      body: file,
    });
    if (!put.ok) {
      setPending(false);
      setStatus("Upload interrupted. Retry with the same file.");
      return;
    }
    setStatus("Checking file…");
    const complete = await fetch("/api/v1/admin/assets/complete", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ intentId: started.data.intentId }),
    });
    setPending(false);
    if (!complete.ok) {
      setStatus("Validation failed. The file stays in quarantine and is not public.");
      return;
    }
    setStatus("Held in private quarantine. Rights, alt text and review are still required.");
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = event.currentTarget.elements.namedItem("file") as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) {
      setStatus("Choose a file first.");
      return;
    }
    await upload(file);
  }

  return (
    <form className="admin-stack" onSubmit={onSubmit}>
      <label>
        Camera or file
        <input
          id="file"
          name="file"
          type="file"
          accept="image/jpeg,image/png,image/webp,image/svg+xml"
          capture="environment"
        />
      </label>
      <button className="torq-btn" data-primary="true" type="submit" disabled={pending}>
        Upload to quarantine
      </button>
      <p className="editorial-copy" aria-live="polite">
        {status}
      </p>
    </form>
  );
}
