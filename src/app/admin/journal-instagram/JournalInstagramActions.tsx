"use client";

import { useState } from "react";

export function JournalInstagramActions({
  posts,
}: {
  posts: Array<{
    id: string;
    caption: string | null;
    timestamp: string;
    permalink: string;
    displayPermitted: boolean;
    withheldReason: string | null;
    canApprove: boolean;
  }>;
}) {
  const [message, setMessage] = useState<string | null>(null);

  async function run(body: {
    action: "refresh" | "disconnect" | "permit-display";
    postId?: string;
    allOwn?: boolean;
  }) {
    setMessage(null);
    const response = await fetch("/api/v1/admin/journal-instagram", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = (await response.json()) as {
      error?: { message: string };
    };
    if (!response.ok) {
      setMessage(payload.error?.message ?? "The action failed.");
      return;
    }
    window.location.reload();
  }

  return (
    <div>
      <p>
        <button type="button" onClick={() => void run({ action: "refresh" })}>
          Refresh
        </button>{" "}
        <button type="button" onClick={() => void run({ action: "disconnect" })}>
          Disconnect
        </button>{" "}
        <button
          type="button"
          onClick={() => void run({ action: "permit-display", allOwn: true })}
        >
          Approve all own posts
        </button>
      </p>
      {posts.length === 0 ? (
        <p>No stored Instagram posts yet. Refresh after the account is connected.</p>
      ) : (
        <ul>
          {posts.map((post) => (
            <li key={post.id}>
              <p>
                {post.caption ?? "No caption"} ·{" "}
                <time dateTime={post.timestamp}>{post.timestamp}</time>
              </p>
              <p>
                <a href={post.permalink}>Original post</a>
                {" · "}
                {post.displayPermitted
                  ? "Approved for Journal display"
                  : (post.withheldReason ?? "Not approved")}
              </p>
              {post.canApprove && !post.displayPermitted ? (
                <p>
                  <button
                    type="button"
                    onClick={() =>
                      void run({ action: "permit-display", postId: post.id })
                    }
                  >
                    Approve for display
                  </button>
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {message ? <p role="alert">{message}</p> : null}
    </div>
  );
}
