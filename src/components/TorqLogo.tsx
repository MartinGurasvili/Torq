export function TorqLogo({
  decorative = false,
  className,
}: {
  decorative?: boolean;
  className?: string;
}) {
  return (
    // Owner-supplied mark. Keep the original pixels and 4:1 proportions.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className={className ? `torq-logo ${className}` : "torq-logo"}
      src="/brand/torq-logo.png"
      alt={decorative ? "" : "TORQ"}
      width={1024}
      height={256}
    />
  );
}
