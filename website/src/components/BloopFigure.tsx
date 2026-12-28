export const PALETTE = {
  ink: "#181510",
  paper: "#f2ecdf",
  paperBright: "#fffdf7",
  orange: "#ef4b24",
  blue: "#5f8dc4",
  pink: "#e7a2d4",
  olive: "#8b8a3a",
  oliveDeep: "#74732c",
  lilac: "#c9b3ee",
  mint: "#b9e5cf",
  bloop: "#d9a4ea",
  bloopShade: "#b77dd4",
  bloopLight: "#f3def9",
  cheek: "#ef8a73",
} as const;

export type BloopMood = "open" | "happy" | "wow" | "determined" | "calm";

type BloopFigureProps = {
  mood?: BloopMood;
  line?: string;
  body?: string;
  shade?: string;
  highlight?: string;
  cheek?: string;
};

/**
 * Bloop, centred on 0,0 — roughly 150 x 148 units.
 * Drawn as a flat riso cut-out: outline, two body tones, highlight, face.
 */
export function BloopFigure({
  mood = "open",
  line = PALETTE.ink,
  body = PALETTE.bloop,
  shade = PALETTE.bloopShade,
  highlight = PALETTE.bloopLight,
  cheek = PALETTE.cheek,
}: BloopFigureProps) {
  return (
    <g className="bloop-figure">
      <path
        d="M0 -73 C40 -76 72 -48 75 -6 C78 38 48 72 4 74 C-40 76 -75 46 -75 2 C-75 -42 -42 -71 0 -73 Z"
        fill={body}
        stroke={line}
        strokeWidth="4.6"
        strokeLinejoin="round"
      />
      <path
        d="M62 -28 C72 4 62 42 32 62 C50 42 55 8 48 -20 Z"
        fill={shade}
        opacity="0.9"
      />
      <ellipse
        cx="-27"
        cy="-42"
        rx="27"
        ry="12"
        fill={highlight}
        opacity="0.92"
        transform="rotate(-8 -27 -42)"
      />

      <ellipse cx="-51" cy="19" rx="10" ry="6" fill={cheek} opacity="0.8" />
      <ellipse cx="51" cy="19" rx="10" ry="6" fill={cheek} opacity="0.8" />

      {mood === "open" && (
        <g>
          <ellipse cx="-24" cy="-6" rx="15" ry="19" fill={PALETTE.paperBright} stroke={line} strokeWidth="3.4" />
          <ellipse cx="24" cy="-6" rx="15" ry="19" fill={PALETTE.paperBright} stroke={line} strokeWidth="3.4" />
          <g className="bloop-pupils">
            <circle cx="-21" cy="-4" r="6.4" fill={line} />
            <circle cx="27" cy="-4" r="6.4" fill={line} />
            <circle cx="-23.2" cy="-7.2" r="2" fill={PALETTE.paperBright} />
            <circle cx="24.8" cy="-7.2" r="2" fill={PALETTE.paperBright} />
          </g>
          <path d="M-11 27 Q0 37 11 27" fill="none" stroke={line} strokeWidth="4" strokeLinecap="round" />
        </g>
      )}

      {mood === "happy" && (
        <g>
          <path d="M-38 -1 Q-24 -17 -10 -1" fill="none" stroke={line} strokeWidth="5" strokeLinecap="round" />
          <path d="M10 -1 Q24 -17 38 -1" fill="none" stroke={line} strokeWidth="5" strokeLinecap="round" />
          <path d="M-18 21 Q0 48 18 21 Z" fill={line} stroke={line} strokeWidth="3.6" strokeLinejoin="round" />
          <path d="M-8 36 Q0 41 8 36" fill="none" stroke={PALETTE.bloopLight} strokeWidth="3" strokeLinecap="round" />
        </g>
      )}

      {mood === "wow" && (
        <g>
          <ellipse cx="-24" cy="-8" rx="17" ry="21" fill={PALETTE.paperBright} stroke={line} strokeWidth="3.4" />
          <ellipse cx="24" cy="-8" rx="17" ry="21" fill={PALETTE.paperBright} stroke={line} strokeWidth="3.4" />
          <g className="bloop-pupils">
            <circle cx="-22" cy="-6" r="5" fill={line} />
            <circle cx="26" cy="-6" r="5" fill={line} />
            <circle cx="-23.6" cy="-8.6" r="1.7" fill={PALETTE.paperBright} />
            <circle cx="24.4" cy="-8.6" r="1.7" fill={PALETTE.paperBright} />
          </g>
          <ellipse cx="0" cy="30" rx="6.6" ry="8.6" fill={line} />
        </g>
      )}

      {mood === "determined" && (
        <g>
          <ellipse cx="-24" cy="-5" rx="15" ry="17" fill={PALETTE.paperBright} stroke={line} strokeWidth="3.4" />
          <ellipse cx="24" cy="-5" rx="15" ry="17" fill={PALETTE.paperBright} stroke={line} strokeWidth="3.4" />
          <g className="bloop-pupils">
            <circle cx="-22" cy="-3" r="6" fill={line} />
            <circle cx="26" cy="-3" r="6" fill={line} />
            <circle cx="-24" cy="-6" r="1.9" fill={PALETTE.paperBright} />
            <circle cx="24" cy="-6" r="1.9" fill={PALETTE.paperBright} />
          </g>
          <path d="M-40 -25 L-12 -17" fill="none" stroke={line} strokeWidth="5" strokeLinecap="round" />
          <path d="M40 -25 L12 -17" fill="none" stroke={line} strokeWidth="5" strokeLinecap="round" />
          <path d="M-11 29 Q0 23 12 30" fill="none" stroke={line} strokeWidth="4.2" strokeLinecap="round" />
        </g>
      )}

      {mood === "calm" && (
        <g>
          <path d="M-38 -5 Q-24 8 -10 -5" fill="none" stroke={line} strokeWidth="5" strokeLinecap="round" />
          <path d="M10 -5 Q24 8 38 -5" fill="none" stroke={line} strokeWidth="5" strokeLinecap="round" />
          <path d="M-9 28 Q0 35 9 28" fill="none" stroke={line} strokeWidth="4" strokeLinecap="round" />
        </g>
      )}
    </g>
  );
}
