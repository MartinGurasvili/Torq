import { RouteBookClient } from "@/components/RouteBookClient";

export default function RouteBookPage() {
  return (
    <main className="route-book-page">
      <h1>Route book</h1>
      <p>Five untimed stages with the same landmarks and reward tiers as the drive.</p>
      <RouteBookClient />
    </main>
  );
}
