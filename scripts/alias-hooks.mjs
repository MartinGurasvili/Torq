import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const srcRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "src");

function resolveSrc(specifier) {
  const base = join(srcRoot, specifier.slice(2));
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.js`,
    `${base}.mjs`,
    join(base, "index.ts"),
    join(base, "index.tsx"),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return pathToFileURL(candidate).href;
    }
  }
  return pathToFileURL(`${base}.ts`).href;
}

function resolveRelative(specifier, parentURL) {
  if (!parentURL || !(specifier.startsWith("./") || specifier.startsWith("../"))) {
    return null;
  }
  if (/\.[cm]?[jt]sx?$/.test(specifier)) {
    return null;
  }
  const base = new URL(specifier, parentURL);
  const path = fileURLToPathSafe(base);
  const candidates = [
    path,
    `${path}.ts`,
    `${path}.tsx`,
    `${path}.js`,
    `${path}.mjs`,
    join(path, "index.ts"),
    join(path, "index.tsx"),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return pathToFileURL(candidate).href;
    }
  }
  return null;
}

function fileURLToPathSafe(url) {
  return fileURLToPath(url);
}

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("@/")) {
    return { shortCircuit: true, url: resolveSrc(specifier) };
  }
  const relative = resolveRelative(specifier, context.parentURL);
  if (relative) {
    return { shortCircuit: true, url: relative };
  }
  return nextResolve(specifier, context);
}
