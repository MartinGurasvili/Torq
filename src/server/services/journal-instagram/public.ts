import {
  journalInstagramTokenExpiresAt,
  journalNow,
} from "./config";
import { readJournalInstagramDerivative } from "./derivatives";
import { JournalInstagramError } from "./errors";
import {
  getJournalInstagramConnection,
  getJournalInstagramPost,
  listJournalInstagramPosts,
} from "./store";

export type JournalInstagramPublicImage = {
  id: string;
  caption: string | null;
  timestamp: string;
  permalink: string;
  src: string;
  alt: string;
};

export type JournalInstagramPublicProjection = {
  status: "unavailable" | "ready";
  unavailableReason: string | null;
  images: JournalInstagramPublicImage[];
};

const UNAVAILABLE_COPY =
  "Instagram images are unavailable until the TORQ account is connected.";

export function getJournalInstagramPublic(): JournalInstagramPublicProjection {
  if (!journalInstagramPubliclyReady()) {
    return {
      status: "unavailable",
      unavailableReason: UNAVAILABLE_COPY,
      images: [],
    };
  }
  const images = listJournalInstagramPosts()
    .filter((post) => post.displayPermitted && post.derivativeName && post.mime)
    .map((post) => ({
      id: post.id,
      caption: post.caption,
      timestamp: post.timestamp,
      permalink: post.permalink,
      src: `/api/v1/journal/instagram/${encodeURIComponent(post.id)}/image`,
      alt: post.caption ?? "Instagram post",
    }));
  if (images.length === 0) {
    return {
      status: "unavailable",
      unavailableReason: UNAVAILABLE_COPY,
      images: [],
    };
  }
  return { status: "ready", unavailableReason: null, images };
}

export function readPublicJournalInstagramImage(id: string): {
  bytes: Buffer;
  mime: string;
} {
  if (!journalInstagramPubliclyReady()) {
    throw new JournalInstagramError("NOT_FOUND", "Image not found.");
  }
  const post = getJournalInstagramPost(id);
  if (!post || !post.displayPermitted || !post.derivativeName || !post.mime) {
    throw new JournalInstagramError("NOT_FOUND", "Image not found.");
  }
  return {
    bytes: readJournalInstagramDerivative(post.derivativeName),
    mime: post.mime,
  };
}

export function journalInstagramPubliclyReady(): boolean {
  const connection = getJournalInstagramConnection();
  if (connection.state !== "local") {
    return false;
  }
  if (connection.authFailed) {
    return false;
  }
  if (!connection.publishPermitted) {
    return false;
  }
  if (tokenExpired(connection.tokenExpiresAt ?? journalInstagramTokenExpiresAt())) {
    return false;
  }
  return true;
}

export function tokenExpired(expiresAt: string | null): boolean {
  if (!expiresAt) {
    return false;
  }
  const parsed = Date.parse(expiresAt);
  if (Number.isNaN(parsed)) {
    return true;
  }
  return parsed <= journalNow().getTime();
}
