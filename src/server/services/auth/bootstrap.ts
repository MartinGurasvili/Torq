import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dataDir, isLocalLike, tokenKey } from "./config";
import { encryptSecret, hashPassword, randomId } from "./crypto";
import { getAuthDb } from "./db";
import { generateTotpSecret } from "./totp";
import type { StaffRole } from "./roles";

const LOCAL_ACCOUNTS: Array<{
  email: string;
  displayName: string;
  roles: StaffRole[];
}> = [
  { email: "owner@local.torq", displayName: "Local owner", roles: ["owner"] },
  { email: "editor@local.torq", displayName: "Local editor", roles: ["editor"] },
  {
    email: "operations@local.torq",
    displayName: "Local operations",
    roles: ["operations"],
  },
  { email: "rewards@local.torq", displayName: "Local rewards", roles: ["rewards"] },
  {
    email: "partnerships@local.torq",
    displayName: "Local partnerships",
    roles: ["partnerships"],
  },
  { email: "analyst@local.torq", displayName: "Local analyst", roles: ["analyst"] },
];

let bootstrapped = false;
let bootstrapPromise: Promise<void> | null = null;

function staffCount(): number {
  const row = getAuthDb()
    .prepare(`SELECT COUNT(*) AS n FROM staff_users`)
    .get() as { n: number };
  return Number(row.n);
}

async function seedLocalStaff(): Promise<void> {
  if (!isLocalLike() || staffCount() > 0) {
    bootstrapped = true;
    return;
  }
  const password =
    process.env.TORQ_LOCAL_STAFF_PASSWORD?.trim() ||
    `local-${randomId("pw").slice(3)}`;
  const lines = [
    "TORQ local staff bootstrap. Do not commit this file.",
    "Password applies to every local fixture account below.",
    `password=${password}`,
    "",
  ];
  const passwordHash = await hashPassword(password);
  const now = new Date().toISOString();
  const key = tokenKey();
  const insertUser = getAuthDb().prepare(
    `INSERT INTO staff_users
      (id, email, display_name, password_hash, totp_secret_enc, disabled, created_at)
     VALUES (?, ?, ?, ?, ?, 0, ?)`,
  );
  const insertRole = getAuthDb().prepare(
    `INSERT INTO staff_roles (staff_id, role) VALUES (?, ?)`,
  );
  for (const account of LOCAL_ACCOUNTS) {
    const id = randomId("stf");
    const totpSecret = generateTotpSecret();
    insertUser.run(
      id,
      account.email,
      account.displayName,
      passwordHash,
      encryptSecret(totpSecret, key),
      now,
    );
    for (const role of account.roles) {
      insertRole.run(id, role);
    }
    lines.push(
      `${account.email} roles=${account.roles.join(",")} totp=${totpSecret}`,
    );
  }
  mkdirSync(dataDir(), { recursive: true, mode: 0o700 });
  writeFileSync(
    join(dataDir(), "local-staff-bootstrap.txt"),
    `${lines.join("\n")}\n`,
    { encoding: "utf8", mode: 0o600 },
  );
  bootstrapped = true;
}

export async function ensureLocalStaffBootstrap(): Promise<void> {
  if (bootstrapped) {
    return;
  }
  if (!bootstrapPromise) {
    bootstrapPromise = seedLocalStaff().finally(() => {
      bootstrapPromise = null;
    });
  }
  await bootstrapPromise;
}

export function resetBootstrapFlagForTests(): void {
  bootstrapped = false;
  bootstrapPromise = null;
}

export const LOCAL_STAFF_EMAILS = LOCAL_ACCOUNTS.map((account) => account.email);
