import { redirect } from "next/navigation";
import {
  isStaffAuthError,
  requireStaff,
  type StaffPrincipal,
  type StaffRole,
} from "@/server/services/auth";

export async function requireAdminPage(
  ...roles: StaffRole[]
): Promise<StaffPrincipal> {
  try {
    return await requireStaff(...roles);
  } catch (error) {
    if (isStaffAuthError(error) && error.code === "FORBIDDEN") {
      redirect("/admin");
    }
    redirect("/admin/login");
  }
}
