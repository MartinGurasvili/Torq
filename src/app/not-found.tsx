import Link from "next/link";

export default function NotFound() {
  return (
    <main className="home-page">
      <h1>Page not found</h1>
      <p>
        <Link href="/">Return home</Link> or <Link href="/shop">shop the drop</Link>.
      </p>
    </main>
  );
}
