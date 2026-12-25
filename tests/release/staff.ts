import { readFileSync } from "node:fs";
import { join } from "node:path";

export type StaffFixture = {
  email: string;
  password: string;
  totp: string;
};

function bootstrapPath(): string {
  return join(process.cwd(), "data", "local-staff-bootstrap.txt");
}

export function readStaffFixture(email: string): StaffFixture {
  const text = readFileSync(bootstrapPath(), "utf8");
  const password = text.match(/^password=(.*)$/m)?.[1];
  const totp = text.match(new RegExp(`^${email} .* totp=(\\S+)`, "m"))?.[1];
  if (!password || !totp) {
    throw new Error(`Local staff bootstrap is missing ${email}.`);
  }
  return { email, password, totp };
}
