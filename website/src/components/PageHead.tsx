import type { ReactNode } from "react";

/** Route header shared by every sub-page: sky strip, kicker, h1 and lead. */
export function PageHead({
  kicker,
  title,
  lead,
}: {
  kicker: string;
  title: ReactNode;
  lead?: ReactNode;
}) {
  return (
    <header className="page-head">
      <div className="page-head__bg" aria-hidden="true">
        <div className="sky__stars" />
        <div className="sky__glow sky__glow--a" />
        <div className="sky__glow sky__glow--b" />
      </div>
      <div className="wrap">
        <p className="kick">{kicker}</p>
        <h1>{title}</h1>
        {lead ? <p className="lead">{lead}</p> : null}
      </div>
    </header>
  );
}
