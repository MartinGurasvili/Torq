"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { OriginalDiagram } from "./OriginalDiagram";
import type { DiagramId } from "@/server/services/editorial";

export function ArchiveReader({
  slug,
  title,
  caption,
  credit,
  originalUrl,
  alt,
  diagramId,
  previous,
  next,
}: {
  slug: string;
  title: string;
  caption: string;
  credit: string;
  originalUrl: string | null;
  alt: string;
  diagramId: DiagramId;
  previous: string | null;
  next: string | null;
}) {
  const router = useRouter();

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        router.push("/archive");
      }
      if (event.key === "ArrowLeft" && previous) {
        router.push(`/archive/${previous}`);
      }
      if (event.key === "ArrowRight" && next) {
        router.push(`/archive/${next}`);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [next, previous, router]);

  return (
    <article className="reader-layout">
      <div>
        <div className="reader-print">
          <OriginalDiagram id={diagramId} title={alt} />
        </div>
        <p className="torq-caption">
          <i>{caption}</i>
          <b>TORQ</b>
        </p>
      </div>
      <div>
        <p className="editorial-kicker">Reader</p>
        <h1 className="editorial-title">{title}</h1>
        <p className="editorial-copy">Credit: {credit}</p>
        {originalUrl ? (
          <p className="editorial-copy">
            Original:{" "}
            <a href={originalUrl} rel="noopener noreferrer">
              source link
            </a>
          </p>
        ) : (
          <p className="editorial-copy">
            Placeholder study. No third-party photograph is published.
          </p>
        )}
        <div className="reader-nav">
          {previous ? (
            <Link href={`/archive/${previous}`}>Previous</Link>
          ) : (
            <span>Previous</span>
          )}
          {next ? <Link href={`/archive/${next}`}>Next</Link> : <span>Next</span>}
          <Link href="/archive">Close</Link>
        </div>
        <p className="editorial-copy">
          Keyboard: left and right to move, Escape to close. Print {slug}.
        </p>
      </div>
    </article>
  );
}
