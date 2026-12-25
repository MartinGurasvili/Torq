import { notFound } from "next/navigation";
import { ArchiveReader } from "@/components/editorial/ArchiveReader";
import { EditorialFrame } from "@/components/editorial/EditorialFrame";
import {
  getPublishedPrint,
  isEditorialError,
  neighbourSlugs,
} from "@/server/services/editorial";

export const dynamic = "force-dynamic";

export default async function ArchivePrintPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  let print;
  let neighbours;
  try {
    print = getPublishedPrint(slug);
    neighbours = neighbourSlugs(slug);
  } catch (error) {
    if (isEditorialError(error) && error.code === "NOT_FOUND") {
      notFound();
    }
    throw error;
  }
  return (
    <EditorialFrame pageClass="archive-page">
      <ArchiveReader {...print} {...neighbours} />
    </EditorialFrame>
  );
}
