import { redirect } from "next/navigation";
import {
  isStaffAuthError,
  requireStaff,
  type StaffPrincipal,
} from "@/server/services/auth";

export async function requirePartnershipsPage(): Promise<StaffPrincipal> {
  try {
    return await requireStaff("partnerships");
  } catch (error) {
    if (isStaffAuthError(error) && error.code === "FORBIDDEN") {
      redirect("/admin");
    }
    redirect("/admin/login");
  }
}
