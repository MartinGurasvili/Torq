export const STAFF_ROLES = [
  "editor",
  "operations",
  "rewards",
  "partnerships",
  "analyst",
  "owner",
] as const;

export type StaffRole = (typeof STAFF_ROLES)[number];

export type StaffAssurance = "password" | "mfa";

export function isStaffRole(value: string): value is StaffRole {
  return (STAFF_ROLES as readonly string[]).includes(value);
}

export function staffHasRole(
  granted: readonly StaffRole[],
  required: StaffRole,
): boolean {
  return granted.includes("owner") || granted.includes(required);
}

export function staffSatisfies(
  granted: readonly StaffRole[],
  required: readonly StaffRole[],
): boolean {
  if (required.length === 0) {
    return granted.length > 0;
  }
  return required.some((role) => staffHasRole(granted, role));
}
