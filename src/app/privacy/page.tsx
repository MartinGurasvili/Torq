import { LegalPage } from "@/components/editorial/LegalPage";

export default function PrivacyPage() {
  return (
    <LegalPage kicker="Privacy" title="Privacy notice for the local prototype">
      <p>
        The controller name, contact, lawful basis and processors have not been
        confirmed. This notice does not invent them.
      </p>
      <p>
        Prototype enquiry data, if submitted, stays in a private local inbox on
        this machine. There is no outgoing mail and no public lookup of a
        receipt.
      </p>
      <p>
        Staff tools use an HttpOnly session cookie. Admin routes are denied by
        default. Personal data is not placed in URLs or public caches.
      </p>
    </LegalPage>
  );
}
