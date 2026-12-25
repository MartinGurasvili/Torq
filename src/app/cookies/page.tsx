import { LegalPage } from "@/components/editorial/LegalPage";

export default function CookiesPage() {
  return (
    <LegalPage kicker="Cookies" title="Cookies">
      <p>
        The prototype uses essential cookies only: a guest bag cookie on shop
        routes, and an HttpOnly staff session cookie on admin routes.
      </p>
      <p>
        No advertising pixels or third-party analytics cookies are set by these
        editorial pages. A full cookie notice needs owner review before any live
        collection.
      </p>
    </LegalPage>
  );
}
