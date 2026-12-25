import Link from "next/link";
import type { StaffPrincipal } from "@/server/services/auth";
import { staffHasRole } from "@/server/services/auth";

export function AdminNav({ staff }: { staff: StaffPrincipal }) {
  return (
    <nav className="admin-nav" aria-label="Admin">
      <Link href="/admin">Home</Link>
      {staffHasRole(staff.roles, "editor") ? (
        <>
          <Link href="/admin/content">Content</Link>
          <Link href="/admin/assets">Assets</Link>
          <Link href="/admin/journal-instagram">Journal media</Link>
        </>
      ) : null}
      {staffHasRole(staff.roles, "operations") ? (
        <Link href="/admin/orders">Orders</Link>
      ) : null}
      {staffHasRole(staff.roles, "rewards") ? (
        <>
          <Link href="/admin/campaigns">Campaigns</Link>
          <Link href="/admin/scores">Scores</Link>
        </>
      ) : null}
      {staffHasRole(staff.roles, "partnerships") ? (
        <Link href="/admin/enquiries">Enquiries</Link>
      ) : null}
      {staffHasRole(staff.roles, "analyst") ? (
        <Link href="/admin/reports">Reports</Link>
      ) : null}
    </nav>
  );
}
