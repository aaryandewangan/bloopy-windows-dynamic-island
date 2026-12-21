import type { CSSProperties } from "react";

import type { MediaArt } from "../services/mediaArt";

/**
 * Faded artwork layer for Now Playing surfaces. Fills its positioned parent
 * behind the content: the session image when available, otherwise a
 * platform-branded tint and watermark.
 */
export function MediaArtBackdrop({ art, playing = true }: { art: MediaArt; playing?: boolean }) {
  if (!art.url && !art.tint) return null;
  return (
    <div
      className={`media-bg${playing ? "" : " media-bg--paused"}`}
      aria-hidden="true"
      style={art.tint ? ({ "--media-tint": art.tint } as CSSProperties) : undefined}
    >
      {art.url ? (
        <span className="media-bg__image" style={{ backgroundImage: `url("${art.url}")` }} />
      ) : (
        <>
          <span className="media-bg__tint" />
          {art.label && <span className="media-bg__label">{art.label}</span>}
        </>
      )}
      <span className="media-bg__fade" />
    </div>
  );
}
