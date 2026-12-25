"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { TorqLogo } from "@/components/TorqLogo";

const LINKS = [
  { href: "/shop", label: "Shop" },
  { href: "/expedition", label: "Expedition" },
  { href: "/archive", label: "Archive" },
  { href: "/journal", label: "Journal" },
  { href: "/advertise", label: "Advertise" },
];

export function SiteHeader() {
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(0);
  const panelId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch("/api/v1/bag")
      .then((response) => response.json())
      .then((payload: { data?: { lines?: Array<{ quantity: number }> } }) => {
        const next = payload.data?.lines?.reduce((sum, line) => sum + line.quantity, 0) ?? 0;
        setCount(next);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }
    const panel = panelRef.current;
    const focusable = panel?.querySelectorAll<HTMLElement>("a, button");
    focusable?.[0]?.focus();

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
        return;
      }
      if (event.key !== "Tab" || !focusable || focusable.length === 0) {
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) {
        return;
      }
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <p className="torq-announce">Drop 01 · Alpine Pass expedition</p>
      <header className="torq-header">
        <Link href="/" className="torq-mark" aria-label="TORQ">
          <TorqLogo decorative />
        </Link>
        <nav className="torq-nav-desktop" aria-label="Primary">
          {LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              prefetch={link.href === "/expedition" ? false : undefined}
            >
              {link.label}
            </Link>
          ))}
        </nav>
        <div className="torq-header-actions">
          <Link href="/cart" className="torq-bag-link">
            Bag{count ? ` · ${count}` : ""}
          </Link>
          <button
            ref={buttonRef}
            className="torq-menu-btn"
            type="button"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen((value) => !value)}
          >
            Menu
          </button>
        </div>
        {open ? (
          <div
            ref={panelRef}
            className="torq-menu-panel"
            id={panelId}
            role="dialog"
            aria-modal="true"
            aria-label="Site menu"
          >
            {LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                prefetch={link.href === "/expedition" ? false : undefined}
                onClick={() => setOpen(false)}
              >
                {link.label}
              </Link>
            ))}
            <Link href="/admin" onClick={() => setOpen(false)}>
              Admin
            </Link>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                buttonRef.current?.focus();
              }}
            >
              Close
            </button>
          </div>
        ) : null}
      </header>
    </>
  );
}
