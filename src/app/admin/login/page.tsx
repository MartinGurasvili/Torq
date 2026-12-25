import { AdminLoginForm } from "@/components/editorial/AdminLoginForm";
import "@/components/editorial/editorial.css";

export const dynamic = "force-dynamic";

export default function AdminLoginPage() {
  return (
    <div className="admin-page">
      <div className="editorial-wrap">
        <p className="editorial-kicker">Private / password + MFA</p>
        <h1 className="editorial-title">Staff sign-in</h1>
        <p className="editorial-copy">
          Local fixture accounts are written to <code>data/local-staff-bootstrap.txt</code> on
          first use. Passwords are not committed.
        </p>
        <AdminLoginForm />
      </div>
    </div>
  );
}
