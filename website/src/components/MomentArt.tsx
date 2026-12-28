import { BloopFigure, PALETTE } from "./BloopFigure";

const { ink, paper, orange, blue, pink, olive, oliveDeep, lilac, mint, bloop } = PALETTE;

function Spark({ x, y, s = 1, fill = paper, rotate = 0 }: { x: number; y: number; s?: number; fill?: string; rotate?: number }) {
  return (
    <path
      d="M0 -9 C1.4 -3 3 -1.4 9 0 C3 1.4 1.4 3 0 9 C-1.4 3 -3 1.4 -9 0 C-3 -1.4 -1.4 -3 0 -9 Z"
      fill={fill}
      transform={`translate(${x} ${y}) rotate(${rotate}) scale(${s})`}
    />
  );
}

/* 01 — 07:15 — Bloop wakes up (Home, cornflower blue) */
export function MorningArt() {
  return (
    <svg viewBox="0 0 300 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <rect width="300" height="400" fill={blue} />
      <circle cx="18" cy="392" r="132" fill="#4f7cb4" />
      <circle cx="286" cy="26" r="88" fill="#6b99cf" />

      <Spark x={34} y={140} s={0.7} fill={paper} rotate={12} />
      <Spark x={128} y={96} s={0.5} fill={orange} />
      <Spark x={276} y={182} s={0.75} fill={paper} rotate={-8} />
      <Spark x={28} y={214} s={0.48} fill={paper} />

      {/* morning sun */}
      <g stroke={paper} strokeWidth="4" strokeLinecap="round">
        <path d="M232 8 V20" />
        <path d="M232 124 V136" />
        <path d="M176 70 H188" />
        <path d="M276 70 H288" />
        <path d="M192 30 L201 39" />
        <path d="M263 101 L272 110" />
        <path d="M272 30 L263 39" />
        <path d="M201 101 L192 110" />
      </g>
      <circle cx="232" cy="70" r="40" fill={orange} stroke={ink} strokeWidth="4.5" />
      <path d="M214 56 C220 46 234 42 246 46" fill="none" stroke={paper} strokeWidth="4" strokeLinecap="round" opacity="0.75" />

      {/* clock, set to 07:15 */}
      <g transform="translate(66 72)">
        <circle r="43" fill={paper} stroke={ink} strokeWidth="4.5" />
        <circle r="35" fill="none" stroke={ink} strokeWidth="1.4" opacity="0.3" />
        <path d="M0 -29 V-22 M29 0 H22 M0 29 V22 M-29 0 H-22" stroke={ink} strokeWidth="3.2" strokeLinecap="round" />
        <path d="M0 0 L-19 -8" stroke={ink} strokeWidth="4.6" strokeLinecap="round" />
        <path d="M0 0 L0 25" stroke={ink} strokeWidth="4" strokeLinecap="round" />
        <circle r="5.5" fill={orange} stroke={ink} strokeWidth="3" />
      </g>

      {/* small weather cloud */}
      <path
        d="M142 136 C142 122 156 115 168 121 C174 106 196 104 206 118 C222 113 236 123 234 136 Z"
        fill={paper}
        stroke={ink}
        strokeWidth="3.6"
        strokeLinejoin="round"
      />
      <path d="M156 142 H220 M166 149 H206" stroke={ink} strokeWidth="2.4" strokeLinecap="round" opacity="0.35" />

      {/* Bloop peeking out of bed */}
      <g transform="translate(150 250) scale(1.2)">
        <g className="bloop-bob">
          <path d="M-62 -14 C-88 -22 -104 -44 -101 -62" fill="none" stroke={ink} strokeWidth="7" strokeLinecap="round" />
          <circle cx="-100" cy="-67" r="11" fill={bloop} stroke={ink} strokeWidth="4" />
          <path d="M62 -14 C84 -24 98 -38 103 -52" fill="none" stroke={ink} strokeWidth="7" strokeLinecap="round" />
          <circle cx="104" cy="-57" r="11" fill={bloop} stroke={ink} strokeWidth="4" />
          <BloopFigure mood="open" />
        </g>
      </g>

      {/* duvet */}
      <path
        d="M0 400 C8 362 36 340 74 344 C100 314 150 310 180 332 C218 322 260 340 280 370 C287 380 292 390 294 400 Z"
        fill={paper}
        stroke={ink}
        strokeWidth="4.5"
        strokeLinejoin="round"
      />
      <path d="M30 356 C66 340 108 342 140 350" fill="none" stroke={orange} strokeWidth="6" strokeLinecap="round" />
      <path d="M44 400 C56 374 84 360 116 362 M158 400 C164 372 184 356 208 356 M236 400 C230 382 216 370 198 368" fill="none" stroke={ink} strokeWidth="3" strokeLinecap="round" opacity="0.5" />
      <Spark x={228} y={380} s={0.6} fill={ink} rotate={14} />
    </svg>
  );
}

/* 02 — 08:40 — Press play (Now Playing, pink) */
export function MusicArt() {
  return (
    <svg viewBox="0 0 300 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <rect width="300" height="400" fill={pink} />
      <circle cx="284" cy="348" r="112" fill="#de93ca" />

      {/* record */}
      <g>
        <circle cx="66" cy="180" r="108" fill={ink} />
        <circle cx="66" cy="180" r="82" fill="none" stroke={paper} strokeWidth="1.6" opacity="0.32" />
        <circle cx="66" cy="180" r="58" fill="none" stroke={paper} strokeWidth="1.6" opacity="0.32" />
        <circle cx="66" cy="180" r="37" fill={orange} stroke={paper} strokeWidth="4" />
        <circle cx="66" cy="180" r="6" fill={paper} />
        <path d="M126 105 A92 92 0 0 1 160 131" fill="none" stroke={paper} strokeWidth="5" strokeLinecap="round" opacity="0.65" />
      </g>

      {/* lyric bubble */}
      <g transform="rotate(4 218 50)">
        <path d="M178 68 L168 86 L192 72 Z" fill={paper} stroke={ink} strokeWidth="4" strokeLinejoin="round" />
        <rect x="150" y="24" width="132" height="50" rx="16" fill={paper} stroke={ink} strokeWidth="4" />
        <path d="M168 41 H240" stroke={ink} strokeWidth="5" strokeLinecap="round" />
        <path d="M168 54 H202" stroke={orange} strokeWidth="5" strokeLinecap="round" />
        <path d="M214 54 H250" stroke={ink} strokeWidth="5" strokeLinecap="round" opacity="0.45" />
      </g>

      {/* little notes */}
      <g transform="translate(122 128) rotate(-14)">
        <ellipse cx="0" cy="0" rx="10" ry="7" fill={paper} stroke={ink} strokeWidth="3.4" />
        <path d="M9 -3 V-34 C18 -33 25 -28 25 -19 C21 -22 15 -23 9 -22" fill="none" stroke={ink} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      </g>
      <g transform="translate(274 196) rotate(12)">
        <ellipse cx="0" cy="0" rx="8" ry="6" fill={ink} />
        <path d="M7 -3 V-28 C14 -27 19 -23 20 -16 C17 -18 12 -19 7 -18" fill="none" stroke={ink} strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
      </g>

      {/* Bloop with headphones */}
      <g transform="translate(178 212) rotate(5) scale(1.08)">
        <g className="bloop-bob">
          <path d="M-60 16 C-88 20 -102 36 -100 54" fill="none" stroke={ink} strokeWidth="7" strokeLinecap="round" />
          <circle cx="-99" cy="59" r="11" fill={bloop} stroke={ink} strokeWidth="4" />
          <path d="M60 0 C86 -12 100 -30 96 -48" fill="none" stroke={ink} strokeWidth="7" strokeLinecap="round" />
          <circle cx="95" cy="-53" r="11" fill={bloop} stroke={ink} strokeWidth="4" />
          <BloopFigure mood="happy" />
          {/* headphones */}
          <path d="M-72 -28 C-72 -110 72 -110 72 -28" fill="none" stroke={ink} strokeWidth="13" strokeLinecap="round" />
          <path d="M-58 -54 C-46 -88 46 -88 58 -54" fill="none" stroke={paper} strokeWidth="4" strokeLinecap="round" opacity="0.65" />
          <rect x="-94" y="-42" width="31" height="62" rx="14" fill={paper} stroke={ink} strokeWidth="4.5" />
          <rect x="63" y="-42" width="31" height="62" rx="14" fill={paper} stroke={ink} strokeWidth="4.5" />
          <rect x="-88" y="-30" width="11" height="38" rx="5.5" fill={orange} />
          <rect x="77" y="-30" width="11" height="38" rx="5.5" fill={orange} />
        </g>
      </g>

      {/* 16-band visualizer */}
      <g>
        {[26, 46, 20, 58, 34, 74, 48, 30, 68, 42, 22, 56, 36, 64, 26, 42].map((h, i) => (
          <rect
            key={i}
            x={22 + i * 16.4}
            y={378 - h}
            width="10.5"
            height={h}
            rx="4.5"
            fill={i % 5 === 1 ? ink : i % 4 === 2 ? orange : paper}
            stroke={ink}
            strokeWidth={i % 5 === 1 ? 0 : 2.6}
          />
        ))}
      </g>
    </svg>
  );
}

/* 03 — 10:05 — Lock in (Focus, olive) */
export function FocusArt() {
  return (
    <svg viewBox="0 0 300 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <defs>
        <pattern id="focusDots" width="9" height="9" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1.7" fill={paper} opacity="0.4" />
        </pattern>
      </defs>
      <rect width="300" height="400" fill={olive} />
      <rect x="220" y="0" width="80" height="118" fill="url(#focusDots)" />
      <circle cx="0" cy="400" r="90" fill={oliveDeep} opacity="0.6" />

      {/* timer ring */}
      <circle cx="150" cy="214" r="128" fill="none" stroke={paper} strokeWidth="2" strokeDasharray="3 10" opacity="0.75" />
      <circle cx="150" cy="214" r="116" fill="none" stroke={paper} strokeWidth="14" opacity="0.26" />
      <circle
        cx="150"
        cy="214"
        r="116"
        fill="none"
        stroke={orange}
        strokeWidth="14"
        strokeLinecap="round"
        strokeDasharray="728"
        strokeDashoffset="212"
        transform="rotate(-90 150 214)"
      />

      {/* phase label */}
      <g>
        <rect x="88" y="22" width="124" height="46" rx="23" fill={paper} stroke={ink} strokeWidth="4" />
        <circle cx="110" cy="45" r="6.5" fill={orange} stroke={ink} strokeWidth="2.5" />
        <text x="160" y="50.5" textAnchor="middle" className="art-mono art-mono--lg" fill={ink}>
          25:00
        </text>
      </g>

      {/* Bloop, cross-legged, sprouting */}
      <g transform="translate(150 230) scale(1.02)">
        <g className="bloop-bob">
          <path
            d="M-44 58 C-84 68 -92 96 -54 98 C-32 99 -12 88 0 79 C12 88 32 99 54 98 C92 96 84 68 44 58"
            fill={bloop}
            stroke={ink}
            strokeWidth="4.5"
            strokeLinejoin="round"
          />
          <path d="M-62 12 C-88 24 -100 42 -95 56" fill="none" stroke={ink} strokeWidth="7" strokeLinecap="round" />
          <circle cx="-94" cy="61" r="11" fill={bloop} stroke={ink} strokeWidth="4" />
          <path d="M62 12 C88 24 100 42 95 56" fill="none" stroke={ink} strokeWidth="7" strokeLinecap="round" />
          <circle cx="94" cy="61" r="11" fill={bloop} stroke={ink} strokeWidth="4" />
          <BloopFigure mood="happy" />
          {/* sprout */}
          <path d="M0 -76 C0 -88 0 -98 1 -107" fill="none" stroke={ink} strokeWidth="4.5" strokeLinecap="round" />
          <path d="M0 -94 C-18 -98 -25 -112 -23 -122 C-8 -119 2 -109 0 -94 Z" fill={mint} stroke={ink} strokeWidth="4" strokeLinejoin="round" />
          <path d="M1 -102 C16 -108 27 -118 29 -128 C12 -128 -1 -117 1 -102 Z" fill={paper} stroke={ink} strokeWidth="4" strokeLinejoin="round" />
          <path d="M-18 -114 L-2 -98 M23 -120 L3 -104" fill="none" stroke={ink} strokeWidth="2.4" strokeLinecap="round" opacity="0.6" />
        </g>
      </g>

      {/* potted plant */}
      <g transform="translate(48 334)">
        <path d="M0 0 C-5 -22 3 -44 0 -62" fill="none" stroke={ink} strokeWidth="4" strokeLinecap="round" />
        <path d="M0 -30 C-24 -30 -36 -50 -32 -66 C-12 -62 -2 -48 0 -30 Z" fill={mint} stroke={ink} strokeWidth="3.8" strokeLinejoin="round" />
        <path d="M0 -44 C20 -52 38 -50 44 -38 C28 -28 10 -30 0 -44 Z" fill={paper} stroke={ink} strokeWidth="3.8" strokeLinejoin="round" />
        <path d="M-21 -36 L-3 -44 M28 -36 L3 -42" fill="none" stroke={ink} strokeWidth="2.2" strokeLinecap="round" opacity="0.55" />
        <path d="M-22 0 H22 L16 38 H-16 Z" fill={orange} stroke={ink} strokeWidth="4" strokeLinejoin="round" />
        <path d="M-20 12 H20" stroke={paper} strokeWidth="4" strokeLinecap="round" opacity="0.85" />
      </g>

      {/* sticky note */}
      <g transform="rotate(7 250 338)">
        <rect x="214" y="304" width="74" height="68" fill={paper} stroke={ink} strokeWidth="4" />
        <path d="M228 322 H274 M228 335 H274 M228 348 H256" stroke={ink} strokeWidth="4.2" strokeLinecap="round" />
        <path d="M242 359 L249 365 L264 354" fill="none" stroke={orange} strokeWidth="4.4" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  );
}

/* 04 — 13:30 — Game on (Performance, vermilion) */
export function GameArt() {
  return (
    <svg viewBox="0 0 300 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <defs>
        <pattern id="gameDots" width="10" height="10" patternUnits="userSpaceOnUse">
          <circle cx="3" cy="3" r="1.8" fill={ink} opacity="0.28" />
        </pattern>
      </defs>
      <rect width="300" height="400" fill={orange} />
      <path d="M300 250 L300 400 L150 400 Z" fill="#d63f1b" />
      <rect x="0" y="300" width="86" height="100" fill="url(#gameDots)" />

      {/* frame-time plot */}
      <text x="20" y="35" className="art-mono" fill={ink}>
        FRAME TIME
      </text>
      <g transform="translate(196 22)">
        <rect width="84" height="28" rx="14" fill={paper} stroke={ink} strokeWidth="3.5" />
        <text x="42" y="18.5" textAnchor="middle" className="art-mono" fill={ink}>
          FPS · 1% LOW
        </text>
      </g>
      <path
        d="M18 106 L42 98 L60 112 L78 78 L96 94 L116 72 L134 102 L154 86 L172 108 L194 68 L212 96 L232 80 L252 112 L280 92"
        fill="none"
        stroke={ink}
        strokeWidth="5"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {[
        [78, 78],
        [116, 72],
        [194, 68],
        [252, 112],
      ].map(([cx, cy], i) => (
        <circle key={i} cx={cx} cy={cy} r="4.6" fill={paper} stroke={ink} strokeWidth="3" />
      ))}
      <path d="M20 148 H280" stroke={ink} strokeWidth="2" strokeDasharray="2 8" strokeLinecap="round" opacity="0.5" />

      {/* "no hooks" stamp */}
      <g transform="rotate(-3 133 35)">
        <rect x="90" y="21" width="86" height="28" rx="6" fill={paper} stroke={ink} strokeWidth="3.6" />
        <text x="133" y="39" textAnchor="middle" className="art-mono" fill={ink}>
          NO HOOKS
        </text>
      </g>

      {/* Bloop with a controller */}
      <g transform="translate(150 226) scale(1.1)">
        <g className="bloop-bob">
          <path d="M-62 8 C-90 18 -98 44 -84 62" fill="none" stroke={ink} strokeWidth="7" strokeLinecap="round" />
          <path d="M62 8 C90 18 98 44 84 62" fill="none" stroke={ink} strokeWidth="7" strokeLinecap="round" />
          <BloopFigure mood="determined" />
          <g transform="translate(0 68)">
            <path
              d="M-58 -20 H58 C78 -20 86 -4 88 18 C90 34 74 42 64 28 L52 12 H-52 L-64 28 C-74 42 -90 34 -88 18 C-86 -4 -78 -20 -58 -20 Z"
              fill={paper}
              stroke={ink}
              strokeWidth="4.5"
              strokeLinejoin="round"
            />
            <path d="M-52 -8 H-42 V-18 H-32 V-8 H-22 V2 H-32 V12 H-42 V2 H-52 Z" fill={ink} />
            <circle cx="34" cy="-7" r="6.5" fill={orange} stroke={ink} strokeWidth="3" />
            <circle cx="52" cy="5" r="6.5" fill={mint} stroke={ink} strokeWidth="3" />
            <rect x="-12" y="-6" width="6" height="12" rx="3" fill={ink} />
            <rect x="4" y="-6" width="6" height="12" rx="3" fill={ink} />
          </g>
          <circle cx="-84" cy="62" r="11" fill={bloop} stroke={ink} strokeWidth="4" />
          <circle cx="84" cy="62" r="11" fill={bloop} stroke={ink} strokeWidth="4" />
        </g>
      </g>
    </svg>
  );
}

/* 05 — 16:45 — A gentle tap (Notifications, lilac) */
export function AlertsArt() {
  return (
    <svg viewBox="0 0 300 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <defs>
        <pattern id="alertsDots" width="10" height="10" patternUnits="userSpaceOnUse">
          <circle cx="3" cy="3" r="1.9" fill={ink} opacity="0.3" />
        </pattern>
      </defs>
      <rect width="300" height="400" fill={lilac} />
      <rect x="186" y="286" width="114" height="114" fill="url(#alertsDots)" />
      <circle cx="28" cy="256" r="62" fill="#bca3e6" />

      {/* wavy floor */}
      <path d="M0 382 C48 364 96 386 150 376 C206 366 252 386 300 372 V400 H0 Z" fill={paper} stroke={ink} strokeWidth="4" />

      {/* alert bubbles */}
      <g transform="rotate(-3 84 80)">
        <path d="M88 108 L78 128 L106 112 Z" fill={paper} stroke={ink} strokeWidth="4" strokeLinejoin="round" />
        <rect x="18" y="40" width="124" height="70" rx="18" fill={paper} stroke={ink} strokeWidth="4" />
        <path d="M46 90 C40 78 40 66 48 58 C57 49 72 52 74 64 C76 53 92 50 100 60 C108 70 102 82 94 90 Z" fill={ink} />
        <path d="M48 54 C48 46 60 46 60 54" fill="none" stroke={ink} strokeWidth="4" strokeLinecap="round" />
        <circle cx="118" cy="60" r="9" fill={orange} stroke={ink} strokeWidth="3.4" />
        <path d="M104 74 H128 M104 86 H120" stroke={ink} strokeWidth="4" strokeLinecap="round" opacity="0.5" />
      </g>

      <g transform="rotate(5 232 116)">
        <path d="M200 142 L192 160 L218 146 Z" fill={orange} stroke={ink} strokeWidth="4" strokeLinejoin="round" />
        <rect x="178" y="92" width="104" height="58" rx="17" fill={orange} stroke={ink} strokeWidth="4" />
        <rect x="196" y="108" width="44" height="26" rx="7" fill={paper} stroke={ink} strokeWidth="3.6" />
        <path d="M198 112 L218 126 L238 112" fill="none" stroke={ink} strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M252 108 H270 M252 120 H264" stroke={paper} strokeWidth="4" strokeLinecap="round" />
      </g>

      <g transform="rotate(-7 74 162)">
        <rect x="34" y="142" width="82" height="40" rx="13" fill={mint} stroke={ink} strokeWidth="4" />
        <text x="48" y="168" className="art-mono art-mono--lg" fill={ink}>
          z z z
        </text>
      </g>
      <circle cx="268" cy="50" r="13" fill={paper} stroke={ink} strokeWidth="4" />
      <circle cx="268" cy="50" r="4.5" fill={orange} />

      {/* juggling arcs */}
      <path d="M108 196 C96 214 94 232 108 246" fill="none" stroke={ink} strokeWidth="3" strokeDasharray="2 8" strokeLinecap="round" />
      <path d="M204 190 C220 202 228 218 220 236" fill="none" stroke={ink} strokeWidth="3" strokeDasharray="2 8" strokeLinecap="round" />
      <path d="M86 184 C80 206 84 228 98 244" fill="none" stroke={ink} strokeWidth="2.4" strokeDasharray="2 9" strokeLinecap="round" opacity="0.55" />

      <Spark x={150} y={160} s={0.55} fill={paper} />
      <Spark x={262} y={256} s={0.7} fill={ink} rotate={10} />
      <Spark x={26} y={306} s={0.55} fill={orange} />

      {/* Bloop catching bubbles */}
      <ellipse cx="150" cy="364" rx="62" ry="9" fill={ink} opacity="0.24" />
      <g transform="translate(150 280) scale(1.05)">
        <g className="bloop-bob">
          <path d="M-62 -10 C-88 -24 -98 -46 -90 -64" fill="none" stroke={ink} strokeWidth="7" strokeLinecap="round" />
          <circle cx="-89" cy="-69" r="11" fill={bloop} stroke={ink} strokeWidth="4" />
          <path d="M62 -10 C86 -24 98 -40 96 -58" fill="none" stroke={ink} strokeWidth="7" strokeLinecap="round" />
          <circle cx="96" cy="-63" r="11" fill={bloop} stroke={ink} strokeWidth="4" />
          <BloopFigure mood="wow" />
        </g>
      </g>
    </svg>
  );
}

/* 06 — 21:30 — Curtains down (Privacy, ink) */
export function PrivacyArt() {
  return (
    <svg viewBox="0 0 300 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <rect width="300" height="400" fill={ink} />
      <circle cx="150" cy="218" r="122" fill="#221e17" />

      {/* crescent moon + stars */}
      <g transform="translate(52 52)">
        <circle cx="0" cy="0" r="25" fill={paper} />
        <circle cx="10" cy="-7" r="23" fill={ink} />
      </g>
      <Spark x={260} y={48} s={0.8} fill={paper} rotate={8} />
      <Spark x={222} y={94} s={0.45} fill={orange} />
      <Spark x={274} y={128} s={0.38} fill={paper} />
      <Spark x={24} y={132} s={0.5} fill={paper} />
      <circle cx="90" cy="30" r="2.4" fill={paper} />
      <circle cx="240" cy="70" r="2" fill={paper} />
      <circle cx="30" cy="86" r="2" fill={paper} />

      {/* spotlight */}
      <circle cx="150" cy="214" r="116" fill={paper} />
      <circle cx="150" cy="214" r="126" fill="none" stroke={orange} strokeWidth="3" strokeDasharray="3 10" />
      <circle cx="150" cy="214" r="116" fill="none" stroke={ink} strokeWidth="4" />

      {/* Bloop holding a shield */}
      <g transform="translate(150 206) scale(1.04)">
        <g className="bloop-bob">
          <path d="M-62 16 C-84 30 -96 50 -90 68" fill="none" stroke={ink} strokeWidth="7" strokeLinecap="round" />
          <path d="M62 16 C84 30 96 50 90 68" fill="none" stroke={ink} strokeWidth="7" strokeLinecap="round" />
          <BloopFigure mood="open" />
        </g>
      </g>
      <g transform="translate(150 274) scale(0.92)">
        <path
          d="M0 -56 C26 -56 48 -48 54 -44 C56 -10 48 32 0 62 C-48 32 -56 -10 -54 -44 C-48 -48 -26 -56 0 -56 Z"
          fill={mint}
          stroke={ink}
          strokeWidth="5"
          strokeLinejoin="round"
        />
        <path
          d="M0 -42 C20 -42 36 -36 42 -33 C43 -8 36 24 0 48 C-36 24 -43 -8 -42 -33 C-36 -36 -20 -42 0 -42 Z"
          fill="none"
          stroke={ink}
          strokeWidth="2"
          opacity="0.32"
        />
        <rect x="-14" y="-14" width="28" height="30" rx="5" fill={orange} stroke={ink} strokeWidth="4" />
        <path d="M-8 -14 V-23 C-8 -35 8 -35 8 -23 V-14" fill="none" stroke={ink} strokeWidth="5" strokeLinecap="round" />
        <circle cx="0" cy="2" r="4" fill={ink} />
      </g>
      <circle cx="98" cy="268" r="11" fill={bloop} stroke={ink} strokeWidth="4" />
      <circle cx="202" cy="268" r="11" fill={bloop} stroke={ink} strokeWidth="4" />

      {/* crossed-out mic + camera */}
      <g transform="translate(50 360)">
        <circle r="22" fill="none" stroke={paper} strokeWidth="2.6" />
        <rect x="-5" y="-14" width="10" height="17" rx="5" fill="none" stroke={paper} strokeWidth="2.6" />
        <path d="M-11 -2 C-11 8 11 8 11 -2 M0 9 V15" fill="none" stroke={paper} strokeWidth="2.6" strokeLinecap="round" />
        <path d="M-17 16 L17 -16" stroke={orange} strokeWidth="4.4" strokeLinecap="round" />
      </g>
      <g transform="translate(250 360)">
        <circle r="22" fill="none" stroke={paper} strokeWidth="2.6" />
        <rect x="-14" y="-8" width="28" height="19" rx="4" fill="none" stroke={paper} strokeWidth="2.6" />
        <path d="M-5 -8 L-2 -13 H6 L9 -8" fill="none" stroke={paper} strokeWidth="2.6" strokeLinejoin="round" />
        <circle cx="0" cy="1.5" r="5" fill="none" stroke={paper} strokeWidth="2.6" />
        <path d="M-17 16 L17 -16" stroke={orange} strokeWidth="4.4" strokeLinecap="round" />
      </g>
    </svg>
  );
}
