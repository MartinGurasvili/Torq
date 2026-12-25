import type { JournalInstagramPublicProjection } from "@/server/services/journal-instagram";

export function JournalInstagramSection({
  projection,
}: {
  projection: JournalInstagramPublicProjection;
}) {
  return (
    <section className="journal-instagram" aria-labelledby="journal-instagram-heading">
      <p className="torq-kicker">Community</p>
      <h2 id="journal-instagram-heading">Instagram</h2>
      {projection.status !== "ready" ? (
        <p>
          {projection.unavailableReason ??
            "Instagram images are unavailable until the TORQ account is connected."}
        </p>
      ) : (
        <ul className="journal-instagram-grid">
          {projection.images.map((image) => (
            <li key={image.id}>
              <figure>
                {/* Local stored derivative; next/image is unnecessary for this honest Journal list. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={image.src} alt={image.alt} />
                {image.caption ? (
                  <figcaption>{image.caption}</figcaption>
                ) : null}
                <p>
                  <time dateTime={image.timestamp}>{image.timestamp}</time>
                </p>
                <p>
                  <a href={image.permalink}>View the original post</a>
                </p>
              </figure>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
