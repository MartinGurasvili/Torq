import type { ReactNode } from "react";
import Link from "next/link";
import { TorqLogo } from "@/components/TorqLogo";
import "./editorial.css";

export function EditorialFrame({
  children,
  pageClass,
}: {
  children: ReactNode;
  pageClass: string;
}) {
  return (
    <div className={pageClass}>
      <div className="editorial-wrap">
        <p className="editorial-kicker">
          <Link href="/" className="editorial-home-mark" aria-label="TORQ">
            <TorqLogo decorative />
          </Link>
          {" · "}
          <Link href="/archive">Archive</Link>
          {" · "}
          <Link href="/journal">Journal</Link>
        </p>
        {children}
      </div>
    </div>
  );
}
