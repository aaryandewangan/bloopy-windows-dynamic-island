import Link from "next/link";
import { PageHead } from "../components/PageHead";

export default function NotFound() {
  return (
    <>
      <PageHead
        kicker="Error 404"
        title={
          <>
            This page drifted
            <br />
            off the island.
          </>
        }
        lead="The address is wrong or the page moved. Head back to the island, or take a look at what Bloop does."
      />

      <section className="s s--page">
        <div className="wrap">
          <div className="nf-links rv">
            <Link className="cta cta--hero" href="/">
              Back to home
            </Link>
            <Link className="cta-ghost" href="/features">
              See features
            </Link>
            <Link className="cta-ghost" href="/download">
              Download
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
