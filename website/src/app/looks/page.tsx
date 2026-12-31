import { Eyes } from "../../components/IslandMock";
import { PageHead } from "../../components/PageHead";
import { pageMeta } from "../../lib/seo";

export const metadata = pageMeta(
  "Looks · Bloop",
  "Top Notch or Floating: two shapes for the same Bloop island, plus eye tracking, the force-minimize chevron, the mini music pill and the redesigned mark.",
  "/looks",
);

export default function LooksPage() {
  return (
    <>
      <PageHead
        kicker="Looks"
        title={
          <>
            Top Notch or Floating.
            <br />
            Always yours.
          </>
        }
        lead="Hang Bloop flush against the top edge of your screen, or let a soft pill float just below it. Same island, same eyes, your desktop underneath."
      />

      <section className="s s--page">
        <div className="wrap">
          <div className="duo rv">
            <figure className="lookfig">
              <div className="desk desk--notch" aria-hidden="true">
                <div className="desk__glow" />
                <div className="desk__pill desk__pill--notch">
                  <span className="desk__logo">
                    <Eyes size={17} />
                  </span>
                  <b>Bloop</b>
                  <span className="desk__state">
                    <i />
                    Focus · 24:38
                  </span>
                  <em>21:06</em>
                </div>
                <div className="desk__dock">
                  <i />
                  <i />
                  <i />
                  <i />
                </div>
              </div>
              <figcaption>
                Top Notch
                <span>Pinned flush to the top edge — the classic notch shape.</span>
              </figcaption>
            </figure>

            <figure className="lookfig">
              <div className="desk desk--float" aria-hidden="true">
                <div className="desk__glow desk__glow--b" />
                <div className="desk__pill desk__pill--float">
                  <span className="desk__logo">
                    <Eyes size={17} />
                  </span>
                  <b>Bloop</b>
                  <span className="desk__state">
                    <i />
                    Midnight City · M83
                  </span>
                  <em>21:06</em>
                </div>
                <div className="desk__dock">
                  <i />
                  <i />
                  <i />
                  <i />
                </div>
              </div>
              <figcaption>
                Floating
                <span>A complete pill that hovers just below the edge, shadow and all.</span>
              </figcaption>
            </figure>
          </div>

          <div className="chips rv" aria-label="Also on the island">
            <span className="chip">
              <i style={{ background: "var(--mint)" }} /> Eye tracking
            </span>
            <span className="chip">
              <i style={{ background: "var(--violet)" }} /> Force-minimize chevron
            </span>
            <span className="chip">
              <i style={{ background: "var(--accent)" }} /> Mini music pill with lyrics
            </span>
            <span className="chip">
              <i style={{ background: "var(--pink)" }} /> Redesigned logo
            </span>
            <span className="chip">
              <i style={{ background: "#ffd08a" }} /> Warm &amp; cool accents
            </span>
          </div>
        </div>
      </section>
    </>
  );
}
