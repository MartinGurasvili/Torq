"use client";

import Link from "next/link";
import { useState } from "react";
import { formatKm } from "@/lib/money";

type Stage = {
  id: string;
  title: string;
  prompt: string;
  warning: string;
  choices: Array<{ id: string; label: string }>;
  revision: number;
};

export function RouteBookClient() {
  const [runId, setRunId] = useState<string | null>(null);
  const [stage, setStage] = useState<Stage | null>(null);
  const [message, setMessage] = useState("Start the untimed route book. No driving skill is required.");
  const [distanceMm, setDistanceMm] = useState(0);
  const [done, setDone] = useState(false);
  const [percent, setPercent] = useState(0);

  async function start() {
    const response = await fetch("/api/v1/runs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "route-book" }),
    });
    const payload = (await response.json()) as { data?: { id: string; stage: Stage } };
    if (!payload.data) {
      setMessage("The route book could not start.");
      return;
    }
    setRunId(payload.data.id);
    setStage(payload.data.stage);
    setDone(false);
    setMessage(payload.data.stage.warning);
  }

  async function choose(choiceId: string) {
    if (!runId || !stage) {
      return;
    }
    const response = await fetch(`/api/v1/runs/${runId}/stages/${stage.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ choiceId, revision: stage.revision }),
    });
    const payload = (await response.json()) as {
      data?: {
        safe: boolean;
        complete: boolean;
        highWaterMm: number;
        nextStage: Stage | null;
        explanation: string;
      };
    };
    if (!payload.data) {
      setMessage("That answer was not accepted.");
      return;
    }
    setDistanceMm(payload.data.highWaterMm);
    setMessage(payload.data.explanation);
    if (payload.data.complete) {
      setDone(true);
      setStage(null);
      await fetch(`/api/v1/runs/${runId}/finish`, { method: "POST" });
      const claim = await fetch(`/api/v1/runs/${runId}/claim`, { method: "POST" });
      const claimed = (await claim.json()) as { data?: { percent: number } };
      setPercent(claimed.data?.percent ?? 0);
      return;
    }
    setStage(payload.data.nextStage);
  }

  return (
    <div className="route-book-page">
      <p>{message}</p>
      <p className="torq-mono">{formatKm(distanceMm)}</p>
      {!runId ? (
        <button type="button" className="torq-btn torq-btn-solid" onClick={() => void start()}>
          Start route book
        </button>
      ) : null}
      {stage ? (
        <fieldset>
          <legend>{stage.title}</legend>
          <p>{stage.prompt}</p>
          <p>{stage.warning}</p>
          {stage.choices.map((choice) => (
            <button key={choice.id} type="button" className="torq-btn" onClick={() => void choose(choice.id)}>
              {choice.label}
            </button>
          ))}
        </fieldset>
      ) : null}
      {done ? (
        <p>
          Route complete. {percent}% earned. <Link href="/cart">Return to bag</Link>
        </p>
      ) : null}
    </div>
  );
}
