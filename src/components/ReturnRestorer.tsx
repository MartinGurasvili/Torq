"use client";

import { useEffect } from "react";
import { restoreReturnState } from "@/lib/return-state";

export function ReturnRestorer({ path }: { path: string }) {
  useEffect(() => {
    restoreReturnState(path);
    const onShow = () => restoreReturnState(path);
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, [path]);
  return null;
}
