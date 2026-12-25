import Link from "next/link";
import { GameHost } from "@/game/host/GameHost";

export default function ExpeditionPage() {
  return (
    <main className="expedition-page">
      <div className="expedition-bar">
        <div>
          <p className="torq-kicker">Alpine Pass</p>
          <h1>Expedition</h1>
        </div>
        <p>
          <Link href="/expedition/route-book">Earn without driving</Link>
          <Link href="/leaderboard">Leaderboard</Link>
          <Link href="/shop">Shop</Link>
        </p>
      </div>
      <GameHost />
    </main>
  );
}
