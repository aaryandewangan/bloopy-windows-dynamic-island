import { ArrowRight, ArrowUpRight, CircleSlash, Info, LockKeyhole } from "lucide-react";
import { PageHead } from "../../components/PageHead";
import {
  PRIVACY_CHOICES,
  PRIVACY_LOOKUPS,
  PRIVACY_LOCAL,
  PRIVACY_NEVER,
  PRIVACY_STATS,
  PRIVACY_STAYS,
} from "../../lib/content";
import { PRIVACY_URL, REPO_URL } from "../../lib/site";
import { pageMeta } from "../../lib/seo";

export const metadata = pageMeta(
  "Privacy · Bloop",
  "What leaves your PC in Bloop: weather, lyrics and missing artwork — three lookups, only when you use those features. No account, no ads, no analytics, no telemetry.",
  "/privacy",
);

export default function PrivacyPage() {
  return (
    <>
      <PageHead
        kicker="Privacy"
        title={
          <>
            What leaves your PC?
            <br />
            Almost nothing.
          </>
        }
        lead="No account, no ads, no analytics, no telemetry. Three lookups ever reach the internet — weather, lyrics and missing artwork — and only when you use those features. Everything else stays in local files on your machine."
      />

      <section className="s s--page">
        <div className="wrap">
          <ul className="pv-stats rv" aria-label="Privacy at a glance">
            {PRIVACY_STATS.map(({ value, label, note, tone }) => (
              <li key={label} className={`pv-stat pv-stat--${tone}`}>
                <span className="pv-stat__num">{value}</span>
                <span className="pv-stat__label">{label}</span>
                <span className="pv-stat__note">{note}</span>
              </li>
            ))}
          </ul>

          <div className="pv-block">
            <div className="pv-head rv">
              <p className="kick">Leaves your PC</p>
              <h2>Three lookups. Nothing else.</h2>
              <p className="lead">
                Only when a feature you use needs the internet, and only the minimum required.
                Bloop sends no identifiers, history or device IDs.
              </p>
            </div>

            <ol className="pv-manifest rv">
              {PRIVACY_LOOKUPS.map(({ n, Icon, title, body, tag, hosts }) => (
                <li key={title} className="pv-row">
                  <div className="pv-row__lead">
                    <span className="pv-row__n">{n}</span>
                    <span className="pv-row__ico">
                      <Icon size={18} aria-hidden="true" />
                    </span>
                    <div className="pv-row__copy">
                      <h3>{title}</h3>
                      <p>{body}</p>
                    </div>
                  </div>
                  <span className="pv-row__wire" aria-hidden="true">
                    <ArrowRight size={16} />
                  </span>
                  <dl className="pv-row__net">
                    <div className="pv-kv">
                      <dt className="pv-kv__k">Sends</dt>
                      <dd className="pv-tag">{tag}</dd>
                    </div>
                    <div className="pv-kv">
                      <dt className="pv-kv__k">To</dt>
                      <dd className="pv-hosts">
                        {hosts.map((host) => (
                          <code key={host} className="pv-host">
                            {host}
                          </code>
                        ))}
                      </dd>
                    </div>
                  </dl>
                </li>
              ))}
            </ol>

            <p className="pv-note rv">
              <Info size={15} aria-hidden="true" />
              <span>
                Request logs at those providers may include your IP address; their own privacy
                policies apply. Bloop sends nothing else.
              </span>
            </p>
          </div>

          <div className="pv-block">
            <div className="pv-head rv">
              <p className="kick">Stays on your PC</p>
              <h2>A local drawer, not a cloud.</h2>
              <p className="lead">
                Preferences, helper status files and cached lyrics live in Bloop&apos;s own folders
                under AppData. They never leave your PC and are removed when you uninstall the app.
              </p>
            </div>

            <div className="pv-vault rv">
              <div className="pv-vault__bar">
                <span className="pv-vault__tag">
                  <i className="pv-vault__dot" aria-hidden="true" />
                  On this PC only
                </span>
                <span className="pv-vault__meta">never uploaded</span>
              </div>
              <ul className="pv-files">
                {PRIVACY_LOCAL.map(({ Icon, path, label, text }) => (
                  <li key={path} className="pv-file">
                    <span className="pv-file__ico">
                      <Icon size={18} aria-hidden="true" />
                    </span>
                    <div className="pv-file__body">
                      <span className="pv-file__path">
                        <LockKeyhole size={12} aria-hidden="true" />
                        {path}
                      </span>
                      <b>{label}</b>
                      <p>{text}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            <ul className="pv-stays rv">
              {PRIVACY_STAYS.map(({ Icon, title, text }) => (
                <li key={title} className="pv-stay">
                  <span className="pv-stay__ico">
                    <Icon size={16} aria-hidden="true" />
                  </span>
                  <b>{title}</b>
                  <p>{text}</p>
                </li>
              ))}
            </ul>
          </div>

          <div className="pv-never rv">
            <div className="pv-never__copy">
              <p className="kick">What we never do</p>
              <h2>
                Nothing to sell.
                <br />
                Nothing to sign into.
              </h2>
              <p>
                Bloop has no accounts, no ads, no analytics and no telemetry. It sends no
                identifiers, history or device IDs, and it never touches files beyond its own
                settings.
              </p>
            </div>
            <ul className="pv-never__list">
              {PRIVACY_NEVER.map((item) => (
                <li key={item} className="pv-never__item">
                  <CircleSlash size={16} aria-hidden="true" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="pv-block">
            <div className="pv-head rv">
              <p className="kick">Your choices</p>
              <h2>You&apos;re in control.</h2>
              <p className="lead">
                Turn things off, revoke access or wipe local data. Nothing is buried in an account
                page, because there isn&apos;t one.
              </p>
            </div>

            <ul className="pv-choices rv">
              {PRIVACY_CHOICES.map(({ n, Icon, tone, title, body }) => (
                <li key={title} className="pv-choice" data-tone={tone}>
                  <div className="pv-choice__top">
                    <span className="pv-choice__ico">
                      <Icon size={17} aria-hidden="true" />
                    </span>
                    <span className="pv-choice__n">{n}</span>
                  </div>
                  <h3>{title}</h3>
                  <p>{body}</p>
                </li>
              ))}
            </ul>
          </div>

          <div className="pv-foot rv">
            <div>
              <span className="pv-foot__stamp">Last updated 23 December 2026</span>
              <h3>The full policy, in plain text.</h3>
              <p>
                What is stored, where it goes and how to remove it. Questions go to an issue on
                GitHub.
              </p>
            </div>
            <div className="pv-foot__links">
              <a className="pv-foot__cta" href={PRIVACY_URL} target="_blank" rel="noreferrer">
                Read PRIVACY.md
                <ArrowUpRight size={14} aria-hidden="true" />
              </a>
              <a className="more" href={`${REPO_URL}/issues`} target="_blank" rel="noreferrer">
                Open an issue
                <ArrowUpRight size={13} aria-hidden="true" />
              </a>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
