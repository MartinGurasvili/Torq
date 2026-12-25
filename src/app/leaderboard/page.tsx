import { formatKm } from "@/lib/money";
import { listLeaderboard } from "@/server/services/runs";

export const dynamic = "force-dynamic";

export default function LeaderboardPage() {
  const scores = listLeaderboard();
  return (
    <main className="leaderboard-page">
      <h1>Leaderboard</h1>
      {scores.length === 0 ? (
        <p>No moderated scores yet. Finish a verified drive and submit an alias if you want to appear here.</p>
      ) : (
        <ol>
          {scores.map((score) => (
            <li key={`${score.alias}-${score.createdAt}`}>
              {score.alias} · <span className="torq-mono">{formatKm(score.distanceMm)}</span>
            </li>
          ))}
        </ol>
      )}
    </main>
  );
}
