import { ArrowUpRight } from "lucide-react";
import { PageHead } from "../../components/PageHead";
import { FAQS } from "../../lib/content";
import { PRIVACY_URL, SUPPORT_URL } from "../../lib/site";
import { pageMeta } from "../../lib/seo";

export const metadata = pageMeta(
  "FAQ · Bloop",
  "Short answers on Bloop: free forever, what it sends to the internet, performance and game capture, notifications in the portable build, music players, and what is new in 3.0.1.",
  "/faq",
);

export default function FaqPage() {
  return (
    <>
      <PageHead
        kicker="FAQ"
        title="Good to know."
        lead="Short answers on install, privacy, performance and what changed in 3.0.1. If something is still unclear, support is one click away."
      />

      <section className="s s--page">
        <div className="wrap narrow">
          <div className="faq rv">
            {FAQS.map((item, i) => (
              <details key={item.q} open={i === 0}>
                <summary>
                  {item.q}
                  <i aria-hidden="true" />
                </summary>
                <p>{item.a}</p>
              </details>
            ))}
          </div>
          <div className="faq__more rv">
            <a className="more" href={SUPPORT_URL} target="_blank" rel="noreferrer">
              Support &amp; troubleshooting
              <ArrowUpRight size={13} aria-hidden="true" />
            </a>
            <a className="more" href={PRIVACY_URL} target="_blank" rel="noreferrer">
              Full privacy policy
              <ArrowUpRight size={13} aria-hidden="true" />
            </a>
          </div>
        </div>
      </section>
    </>
  );
}
