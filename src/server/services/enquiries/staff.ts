import {
  requireStaff,
  type StaffPrincipal,
} from "@/server/services/auth";

export async function requirePartnershipsStaff(): Promise<StaffPrincipal> {
  return requireStaff("partnerships");
}
