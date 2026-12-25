import type { ReactNode } from "react";
import { EditorialFrame } from "./EditorialFrame";

export function LegalPage({
  kicker,
  title,
  children,
}: {
  kicker: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <EditorialFrame pageClass="legal-page">
      <p className="editorial-kicker">{kicker}</p>
      <h1 className="editorial-title">{title}</h1>
      <div className="editorial-copy">{children}</div>
    </EditorialFrame>
  );
}
