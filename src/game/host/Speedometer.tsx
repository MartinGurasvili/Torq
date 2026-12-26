const marks = Array.from({ length: 29 }, (_, index) => {
  const angle = -126 + index * 9;
  const major = index % 4 === 0;
  return (
    <g key={index} transform={`rotate(${angle} 80 80)`}>
      <path d={major ? "M80 13v9" : "M80 14v4"} stroke={index >= 24 ? "#ff9166" : "#f6f1df"} strokeWidth={major ? 2.5 : 1} />
      {major && <text x="80" y="34" transform={`rotate(${-angle} 80 30)`}>{index * 5}</text>}
    </g>
  );
});

export function Speedometer({ speed }: { speed: number }) {
  const fraction = Math.min(1, Math.max(0, speed / 140));
  return (
    <div className="expedition-speedo" role="meter" aria-label="Speed" aria-valuenow={speed}
      aria-valuemin={0} aria-valuemax={140} aria-valuetext={`${speed} km/h`}>
      <svg viewBox="0 0 160 160" aria-hidden="true">
        <circle cx="80" cy="80" r="76" fill="#0b211cf5" stroke="#b8c9b980" strokeWidth="2" />
        <g transform="rotate(144 80 80)" fill="none" strokeWidth="4">
          <circle cx="80" cy="80" r="71" stroke="#385348" pathLength="360" strokeDasharray="252 360" />
          <circle cx="80" cy="80" r="71" stroke="#ffbd59" pathLength="360" strokeDasharray={`${fraction * 252} 360`} />
        </g>
        {marks}
        <g transform={`rotate(${fraction * 252 - 126} 80 80)`} fill="#ffbd59">
          <path d="M79 14h2l3 65h-8z" />
          <circle cx="80" cy="80" r="6" />
        </g>
        <circle cx="80" cy="80" r="3" fill="#12281e" />
      </svg>
      <strong>{speed}</strong><em>km/h</em>
    </div>
  );
}
