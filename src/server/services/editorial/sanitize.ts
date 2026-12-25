const ALLOWED_TAGS = new Set([
  "p",
  "h2",
  "h3",
  "em",
  "strong",
  "a",
  "ul",
  "ol",
  "li",
  "blockquote",
  "figure",
  "figcaption",
  "br",
]);

const ALLOWED_ATTRS: Record<string, Set<string>> = {
  a: new Set(["href", "rel"]),
};

function escapeText(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function safeHref(href: string): string | null {
  const trimmed = href.trim();
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed;
  }
  if (trimmed.startsWith("https://")) {
    return trimmed;
  }
  return null;
}

export function sanitizeArticleHtml(input: string): string {
  const withoutDanger = input
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?>[\s\S]*?<\/style>/gi, "")
    .replace(/on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");

  return withoutDanger.replace(
    /<\/?([a-z0-9]+)([^>]*)>/gi,
    (full, rawTag: string, rawAttrs: string) => {
      const tag = rawTag.toLowerCase();
      const closing = full.startsWith("</");
      if (!ALLOWED_TAGS.has(tag)) {
        return "";
      }
      if (closing) {
        return `</${tag}>`;
      }
      if (tag === "br") {
        return "<br />";
      }
      const allowed = ALLOWED_ATTRS[tag];
      if (!allowed) {
        return `<${tag}>`;
      }
      const attrs: string[] = [];
      const attrRe = /([a-z0-9:-]+)\s*=\s*("([^"]*)"|'([^']*)')/gi;
      let match: RegExpExecArray | null;
      while ((match = attrRe.exec(rawAttrs))) {
        const name = match[1]!.toLowerCase();
        const value = match[3] ?? match[4] ?? "";
        if (!allowed.has(name)) {
          continue;
        }
        if (name === "href") {
          const href = safeHref(value);
          if (!href) {
            continue;
          }
          attrs.push(`href="${escapeText(href)}"`);
          attrs.push(`rel="noopener noreferrer"`);
          continue;
        }
        attrs.push(`${name}="${escapeText(value)}"`);
      }
      return attrs.length > 0 ? `<${tag} ${attrs.join(" ")}>` : `<${tag}>`;
    },
  );
}

export function plainTextFromHtml(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}
