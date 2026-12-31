import { IslandPreview } from "../../components/IslandMock";
import { PageHead } from "../../components/PageHead";
import { MORE, SCENES } from "../../lib/content";
import { pageMeta } from "../../lib/seo";

export const metadata = pageMeta(
  "Features · Bloop",
  "Clock, synced lyrics, a focus timer with finish chimes, live FPS and frame times, quiet notifications, shelf storage, clipboard history and a calendar — everything Bloop puts on your island.",
  "/features",
);

export default function FeaturesPage() {
  return (
    <>
      <PageHead
        kicker="Features"
        title={
          <>
            Everything you glance at,
            <br />
            in one small island.
          </>
        }
        lead="One island at the top of every screen. It only grows when you need it — and folds back into a pill the second you are done."
      />

      <section className="s s--page">
        <div className="wrap">
          {SCENES.map((scene) => (
            <article
              key={scene.n}
              id={scene.mode}
              className={`scene scene--${scene.side} rv`}
              data-tone={scene.tone}
            >
              <div className="scene__screen" aria-hidden="true">
                <div className="scene__glow" />
                <div className="scene__shot">
                  <IslandPreview mode={scene.mode} loading="lazy" />
                </div>
              </div>
              <div className="scene__copy">
                <span className="scene__num">{scene.n}</span>
                <h3>
                  {scene.title[0]}
                  <br />
                  {scene.title[1]}
                </h3>
                <p>{scene.body}</p>
              </div>
            </article>
          ))}

          <div className="rv subhead">
            <p className="kick">Also on the island</p>
            <h2>More in the same glass.</h2>
          </div>
          <div className="grid3">
            {MORE.map(({ Icon, title, text }) => (
              <div key={title} className="card rv">
                <span className="ico">
                  <Icon size={19} aria-hidden="true" />
                </span>
                <h3>{title}</h3>
                <p>{text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
