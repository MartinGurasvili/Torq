import { TorqLogo } from "@/components/TorqLogo";

export function PassPoster({ title = "Alpine Pass" }: { title?: string }) {
  return (
    <figure className="torq-print home-poster">
      <svg viewBox="0 0 1200 720" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Parked expedition 4x4 on a winding mountain pass">
        <defs>
          <linearGradient id="torq-sky" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#7f9aab" />
            <stop offset="42%" stopColor="#e2c39a" />
            <stop offset="100%" stopColor="#c46a2d" />
          </linearGradient>
          <linearGradient id="torq-road" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0%" stopColor="#8d8678" />
            <stop offset="50%" stopColor="#cfc6b4" />
            <stop offset="100%" stopColor="#8d8678" />
          </linearGradient>
        </defs>
        <rect width="1200" height="720" fill="url(#torq-sky)" />
        <circle cx="980" cy="118" r="46" fill="#f3d7a1" />
        <path d="M0 360 L150 230 L280 320 L430 150 L590 300 L760 120 L930 280 L1200 170 L1200 720 L0 720 Z" fill="#173B2A" />
        <path d="M0 430 L210 310 L370 400 L540 240 L730 390 L910 250 L1200 340 L1200 720 L0 720 Z" fill="#2f4a38" />
        <path d="M0 520 C 180 470, 320 560, 500 510 S 820 450, 1200 530 L1200 720 L0 720 Z" fill="#536653" />
        <path d="M40 720 C 210 560, 390 620, 540 500 S 860 400, 1160 455" fill="none" stroke="#6d675c" strokeWidth="78" />
        <path d="M40 720 C 210 560, 390 620, 540 500 S 860 400, 1160 455" fill="none" stroke="url(#torq-road)" strokeWidth="58" />
        <path d="M40 720 C 210 560, 390 620, 540 500 S 860 400, 1160 455" fill="none" stroke="#fcf8ee" strokeWidth="3" strokeDasharray="18 16" />
        <g fill="#173B2A">
          <path d="M150 470 l18 -62 l18 62 z" />
          <path d="M188 478 l16 -50 l16 50 z" />
          <path d="M980 430 l20 -70 l20 70 z" />
          <path d="M1024 438 l16 -54 l16 54 z" />
        </g>
        <g transform="translate(455 430)">
          <rect x="8" y="34" width="196" height="52" rx="2" fill="#d9d3c5" />
          <rect x="46" y="8" width="108" height="34" fill="#cfc6b4" />
          <rect x="58" y="14" width="36" height="20" fill="#7f93a0" />
          <rect x="104" y="14" width="36" height="20" fill="#7f93a0" />
          <rect x="10" y="46" width="22" height="12" fill="#c46a2d" />
          <rect x="176" y="48" width="18" height="10" fill="#fcf8ee" />
          <rect x="70" y="0" width="62" height="8" fill="#8d8678" />
          <circle cx="52" cy="90" r="22" fill="#121713" />
          <circle cx="168" cy="90" r="22" fill="#121713" />
          <circle cx="52" cy="90" r="9" fill="#c5c1b7" />
          <circle cx="168" cy="90" r="9" fill="#c5c1b7" />
        </g>
      </svg>
      <figcaption className="torq-print-caption">
        <span className="torq-caption">{title}</span>
        <TorqLogo className="torq-caption-logo" />
      </figcaption>
    </figure>
  );
}
