"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";

function fieldValue(form: HTMLFormElement, name: string): string {
  const value = new FormData(form).get(name);
  return typeof value === "string" ? value : "";
}

export function AdminLoginForm() {
  const router = useRouter();
  const [step, setStep] = useState<"password" | "mfa">("password");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const form = event.currentTarget;
    const response = await fetch("/api/v1/admin/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: fieldValue(form, "email"),
        password: fieldValue(form, "password"),
      }),
    });
    setPending(false);
    if (!response.ok) {
      setError("Sign-in failed. Check the local staff credentials.");
      return;
    }
    setStep("mfa");
  }

  async function onMfa(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const form = event.currentTarget;
    const response = await fetch("/api/v1/admin/session/mfa", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: fieldValue(form, "code") }),
    });
    setPending(false);
    if (!response.ok) {
      setError("MFA failed. Enter the current authenticator code.");
      return;
    }
    router.push("/admin");
    router.refresh();
  }

  if (step === "mfa") {
    return (
      <form className="admin-form" onSubmit={onMfa}>
        <label>
          Authenticator code
          <input
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            required
          />
        </label>
        {error ? <p className="admin-error">{error}</p> : null}
        <button className="torq-btn" data-primary="true" type="submit" disabled={pending}>
          Verify
        </button>
      </form>
    );
  }

  return (
    <form className="admin-form" onSubmit={onPassword}>
      <label>
        Email
        <input
          name="email"
          type="email"
          autoComplete="username"
          required
        />
      </label>
      <label>
        Password
        <input
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
      </label>
      {error ? <p className="admin-error">{error}</p> : null}
      <button className="torq-btn" data-primary="true" type="submit" disabled={pending}>
        Continue
      </button>
    </form>
  );
}
