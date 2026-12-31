import Link from "next/link";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { HeroIsland } from "../components/HeroIsland";
import { Eyes, ISLAND_MODES, IslandPill, PREVIEW_IMAGES } from "../components/IslandMock";
import { MODE_TONE } from "../lib/content";
import { pageMeta, SITE_DESCRIPTION } from "../lib/seo";

export const metadata = pageMeta(
  "Bloop · A little life at the top of your screen",
  SITE_DESCRIPTION,
  "/",
);

export default function HomePage() {
  return (
    <>
      <HeroIsland />

      <section className="s" id="glance">
        <div className="wrap">
          <div className="rv intro">
            <p className="kick">At a glance</p>
            <h2>
              Eight faces.
              <br />
              One small island.
            </h2>
            <p className="lead">
              Clock, music, focus, game stats, notifications, shelf storage, clipboard history
              and your calendar — each one opens in the same glass, then folds back into a pill
              the second you are done.
            </p>
          </div>

          <div className="glance">
            {ISLAND_MODES.map((mode, i) => (
              <Link
                key={mode.id}
                href={`/features#${mode.id}`}
                className={`gcard rv${i < 2 ? " gcard--wide" : ""}`}
                data-tone={MODE_TONE[mode.id]}
              >
                <span className="gcard__shot" aria-hidden="true">
                  <img
                    src={PREVIEW_IMAGES[mode.id]}
                    width={760}
                    height={420}
                    alt=""
                    loading="lazy"
                    decoding="async"
                  />
                </span>
                <span className="gcard__meta">
                  <b>{mode.label}</b>
                  <span>{mode.blurb}</span>
                </span>
              </Link>
            ))}
          </div>

          <div className="section-more rv">
            <Link className="more" href="/features">
              All eight features in detail
              <ArrowUpRight size={13} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      <section className="s s--promo" aria-label="More about Bloop">
        <div className="wrap">
          <div className="promo-duo">
            <Link className="promo promo--looks rv" href="/looks">
              <span className="promo__kick">Looks</span>
              <h3>
                Top Notch or Floating.
                <br />
                Always yours.
              </h3>
              <p>
                Hang Bloop flush against the top edge of your screen, or let a soft pill float
                just below it. Same island, same eyes, your desktop underneath.
              </p>
              <div className="promo__art" aria-hidden="true">
                <IslandPill />
              </div>
              <span className="more">
                See the looks
                <ArrowRight size={14} aria-hidden="true" />
              </span>
            </Link>

            <Link className="promo promo--privacy rv" href="/privacy">
              <span className="promo__kick">Privacy</span>
              <h3>
                What leaves your PC?
                <br />
                Almost nothing.
              </h3>
              <p>
                No account, no ads, no analytics, no telemetry. Three lookups leave your PC, and
                only when you use those features. Everything else stays local.
              </p>
              <div className="promo__art" aria-hidden="true">
                <span className="promo__face">
                  <Eyes size={30} />
                </span>
                <span className="promo__stamp">No account · no ads · no telemetry</span>
              </div>
              <span className="more">
                Read the privacy ledger
                <ArrowRight size={14} aria-hidden="true" />
              </span>
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
