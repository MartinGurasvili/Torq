import type { DiagramId } from "@/server/services/editorial";
import { ARCHIVE_PLACEHOLDERS } from "@/lib/placeholders";

export function OriginalDiagram({
  id,
  title,
}: {
  id: DiagramId;
  title: string;
}) {
  const src = ARCHIVE_PLACEHOLDERS[id] ?? "/placeholders/archive-highlands.jpg";
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={`${title} Placeholder study, not a TORQ photograph.`}
      width={1280}
      height={960}
    />
  );
}
