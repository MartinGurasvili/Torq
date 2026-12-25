import Link from "next/link";
import { LegalPage } from "@/components/editorial/LegalPage";

export default function ContactPage() {
  return (
    <LegalPage kicker="Contact" title="How to reach TORQ">
      <p>
        A public contact address and named controller have not been supplied for
        this prototype. Partnership briefs can be sent from the advertising page.
      </p>
      <p>
        <Link href="/advertise">Advertise with TORQ</Link>
      </p>
      <p>
        Do not send payment details, discount codes or identity documents through
        this site.
      </p>
    </LegalPage>
  );
}
