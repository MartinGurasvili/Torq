import { redirect } from "next/navigation";
import {
  isStaffAuthError,
  requireStaff,
  type StaffPrincipal,
} from "@/server/services/auth";

export async function requireAnalystPage(): Promise<StaffPrincipal> {
  try {
    return await requireStaff("analyst");
  } catch (error) {
    if (isStaffAuthError(error)) {
      if (error.code === "UNAUTHENTICATED" || error.code === "MFA_REQUIRED") {
        redirect("/admin/login");
      }
    }
    throw error;
  }
}
