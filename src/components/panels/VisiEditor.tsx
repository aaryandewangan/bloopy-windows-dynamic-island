import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  ACTIVITY_NAMES,
  ACCENT_NAMES,
  BODY_NAMES,
  FEELING_NAMES,
  HEAD_NAMES,
  Visi,
  useVisi,
  type AccentName,
  type Activity,
  type BodyName,
  type FeelingName,
  type FigureName,
  type HeadName,
} from "visi-react";

import {
  DEFAULT_VISI_SETTINGS,
  type BloopSettings,
  type EyeVector,
  type VisiSettings,
} from "../../services/bridge";
import { createVisiFor, cursorTarget } from "../../services/visi";
import { Icon } from "../icons";
import "../../styles/visi-editor.css";

const HEAD_LABELS: Record<HeadName, string> = {
  small: "Small",
  capsule: "Capsule",
  big: "Big",
  block: "Block",
  pebble: "Pebble",
  drop: "Drop",
  dome: "Dome",
  loaf: "Loaf",
};

const BODY_LABELS: Record<BodyName, string> = {
  mountain: "Mountain",
  column: "Column",
  square: "Square",
  longneck: "Longneck",
  slight: "Slight",
  shrug: "Shrug",
  taper: "Taper",
};

const FEELING_LABELS: Record<FeelingName, string> = {
  calm: "Calm",
  warm: "Warm",
  curious: "Curious",
  unsure: "Unsure",
  delighted: "Delighted",
  startled: "Startled",
  angry: "Angry",
  deflated: "Deflated",
  docile: "Docile",
  disdainful: "Disdainful",
  neutral: "Neutral",
};

const FEELING_HINTS: Record<FeelingName, string> = {
  calm: "Settled, even and soft",
  warm: "Friendly and open",
  curious: "Alert and leaning in",
  unsure: "Hesitant and questioning",
  delighted: "Bright and bouncy",
  startled: "Wide-eyed surprise",
  angry: "Hot, sharp and tense",
  deflated: "Drooped and low",
  docile: "Gentle and accommodating",
  disdainful: "Unimpressed and side-eyed",
  neutral: "A plain resting face",
};

/**
 * Seed palettes used when a feeling is first given custom colours. They are
 * only starting points for the colour pickers — built-in visi colours stay in
 * use until the user saves an override.
 */
const FEELING_SEEDS: Record<FeelingName, [string, string, string]> = {
  calm: ["#9fe3cf", "#5fb8a5", "#265b60"],
  warm: ["#ffd29b", "#ff9a76", "#7a3b45"],
  curious: ["#bfe2ff", "#7aa7ff", "#3a438a"],
  unsure: ["#d9d5f2", "#a8a1d8", "#56537a"],
  delighted: ["#ffe89a", "#ffb86b", "#a84f6b"],
  startled: ["#fff3b0", "#ffd166", "#b0645a"],
  angry: ["#ffb199", "#ff6b5e", "#7a2333"],
  deflated: ["#b9c6d8", "#7f8fa6", "#3c4759"],
  docile: ["#d8f3c7", "#9fd48c", "#47705a"],
  disdainful: ["#e3c8f5", "#b58ad6", "#563c7a"],
  neutral: ["#d7dde5", "#9aa6b5", "#4a5565"],
};

const FIGURES: { id: FigureName; name: string; head: HeadName; body: BodyName }[] = [
  { id: "sprout", name: "Sprout", head: "big", body: "slight" },
  { id: "visitor", name: "Visitor", head: "capsule", body: "slight" },
  { id: "keeper", name: "Keeper", head: "small", body: "mountain" },
  { id: "sentinel", name: "Sentinel", head: "block", body: "square" },
  { id: "lantern", name: "Lantern", head: "pebble", body: "column" },
  { id: "flame", name: "Flame", head: "drop", body: "taper" },
  { id: "warden", name: "Warden", head: "dome", body: "square" },
];

const ACTIVITY_LABELS: Record<Activity, string> = {
  idle: "Idle",
  listening: "Listen",
  thinking: "Think",
  speaking: "Speak",
  working: "Work",
};

function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className="switch"
      data-on={checked}
      onClick={() => onChange(!checked)}
    >
      <span className="switch__thumb" aria-hidden="true" />
    </button>
  );
}

interface VisiEditorProps {
  settings: BloopSettings;
  onSettings: (patch: Partial<BloopSettings>) => void;
  onBack: () => void;
  eye: EyeVector | null;
}

/**
 * Dedicated visi editor page. Settings → visi character replaces the Settings
 * scroll with this full-page editor: a live preview with every feeling on the
 * left, and every `createVisi` option on the right (character head/body,
 * resting mood, spikiness, ball while working, follow pointer, colours).
 */
export function VisiEditor({ settings, onSettings, onBack, eye }: VisiEditorProps) {
  const visi = settings.visi;
  const [previewFeeling, setPreviewFeeling] = useState<FeelingName | null>(null);
  const [selectedFeeling, setSelectedFeeling] = useState<FeelingName>("calm");
  const [lastGesture, setLastGesture] = useState<AccentName | null>(null);
  const lastTint = useRef(visi.colour_tint || "#b9f5d8");
  const gestureBag = useRef<AccentName[]>([]);
  // Synchronous latest settings for rapid edits: several controls can change
  // within one frame (slider drag, quick clicks) before React re-renders.
  const visiRef = useRef(visi);
  useEffect(() => {
    visiRef.current = visi;
  }, [visi]);

  // Only these options are read when a visi is created; the others are
  // updated in place below so sliders and character picks stay smooth.
  const rebuildKey = [
    visi.ball_while_working,
    visi.follow_pointer,
    visi.colour_turn,
    visi.colour_tint,
    JSON.stringify(visi.feeling_colours ?? {}),
  ].join("|");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const preview = useMemo(() => createVisiFor(visi), [rebuildKey]);
  const previewState = useVisi(preview);

  useEffect(() => {
    if (preview.state.head !== visi.head || preview.state.body !== visi.body) {
      preview.character({ head: visi.head, body: visi.body });
    }
  }, [preview, visi.head, visi.body]);

  useEffect(() => {
    // `setRestingMood` is cheap and keeps the preview's resting face in sync.
    preview.setRestingMood(visi.resting_mood);
  }, [preview, visi.resting_mood]);

  useEffect(() => {
    if (preview.state.spikiness !== visi.spikiness) preview.setSpikiness(visi.spikiness);
  }, [preview, visi.spikiness]);

  useEffect(() => {
    if (visi.colour_tint) lastTint.current = visi.colour_tint;
  }, [visi.colour_tint]);

  useEffect(() => {
    if (!previewFeeling) return;
    const id = window.setTimeout(() => setPreviewFeeling(null), 2600);
    return () => window.clearTimeout(id);
  }, [previewFeeling]);

  const updateVisi = (patch: Partial<VisiSettings>) => {
    const next = { ...visiRef.current, ...patch };
    visiRef.current = next;
    onSettings({ visi: next });
  };

  const tryFeeling = (name: FeelingName) => {
    preview.feel(name, { hold: 2.6, over: 0.28, settleMotion: true });
    setPreviewFeeling(name);
  };

  const tryActivity = (activity: Activity) => {
    switch (activity) {
      case "listening":
        preview.listen();
        break;
      case "thinking":
        preview.think();
        break;
      case "speaking":
        preview.speak();
        break;
      case "working":
        preview.work();
        break;
      default:
        preview.idle();
    }
    setPreviewFeeling(null);
  };

  const playGesture = () => {
    if (gestureBag.current.length === 0) {
      gestureBag.current = [...ACCENT_NAMES];
      for (let i = gestureBag.current.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [gestureBag.current[i], gestureBag.current[j]] = [gestureBag.current[j], gestureBag.current[i]];
      }
    }
    const kind = gestureBag.current.pop() as AccentName;
    if (preview.state.form !== "figure") preview.form("figure");
    preview.speak();
    preview.accent(kind, { size: 1.2, side: Math.random() < 0.5 ? "left" : "right" });
    setLastGesture(kind);
  };

  const selectedPalette = visi.feeling_colours[selectedFeeling];
  const customPalette =
    Array.isArray(selectedPalette) && selectedPalette.length >= 2 ? selectedPalette : null;
  const paletteInputs = customPalette
    ? [customPalette[0], customPalette[1] ?? customPalette[0], customPalette[2] ?? customPalette[1] ?? customPalette[0]]
    : FEELING_SEEDS[selectedFeeling];

  const setFeelingPalette = (colours: string[] | null) => {
    const next = { ...visi.feeling_colours };
    if (colours && colours.length >= 2) next[selectedFeeling] = colours;
    else delete next[selectedFeeling];
    updateVisi({ feeling_colours: next });
  };

  const tintEnabled = visi.colour_tint !== "";
  const turn = visi.colour_turn ?? 0;
  const figureMatch = FIGURES.find((f) => f.head === visi.head && f.body === visi.body);
  const feelingLabel = previewFeeling
    ? `Feeling: ${FEELING_LABELS[previewFeeling]}`
    : `Rests ${FEELING_LABELS[visi.resting_mood]}`;

  return (
    <div className="visi-editor" data-no-toggle>
      <aside className="visi-editor__side card">
        <div className="visi-editor__stage">
          <Visi
            visi={preview}
            framing="bust"
            target={eye ? cursorTarget : null}
            label="Bloop preview"
          />
        </div>
        <div className="visi-editor__caption">
          <strong>
            {HEAD_LABELS[visi.head]} on {BODY_LABELS[visi.body]}
          </strong>
          <span>
            {figureMatch ? `${figureMatch.name} figure` : "Custom figure"} · {feelingLabel}
          </span>
        </div>

        <div className="visi-editor__section-label">All 11 feelings</div>
        <div className="visi-feelings" role="group" aria-label="Preview a feeling">
          {FEELING_NAMES.map((name) => (
            <button
              key={name}
              type="button"
              className="visi-chip visi-chip--feeling"
              aria-pressed={previewFeeling === name}
              title={FEELING_HINTS[name]}
              onClick={() => tryFeeling(name)}
            >
              {FEELING_LABELS[name]}
            </button>
          ))}
        </div>

        <div className="visi-mini-row" role="group" aria-label="Preview an activity">
          {ACTIVITY_NAMES.map((activity) => (
            <button
              key={activity}
              type="button"
              className="visi-chip visi-chip--mini"
              aria-pressed={previewState.activity === activity}
              title={`Play the ${activity} activity`}
              onClick={() => tryActivity(activity)}
            >
              {ACTIVITY_LABELS[activity]}
            </button>
          ))}
        </div>

        <div className="visi-mini-row" role="group" aria-label="Preview form and gesture">
          <button
            type="button"
            className="visi-chip visi-chip--mini"
            aria-pressed={previewState.form === "figure"}
            onClick={() => preview.form("figure")}
          >
            Figure
          </button>
          <button
            type="button"
            className="visi-chip visi-chip--mini"
            aria-pressed={previewState.form === "ball"}
            onClick={() => preview.form("ball")}
          >
            Ball
          </button>
          <button
            type="button"
            className="visi-chip visi-chip--mini visi-chip--accent"
            title={lastGesture ? `Last gesture: ${lastGesture}` : "Play a random Bloop gesture"}
            onClick={playGesture}
          >
            {lastGesture ? `Gesture: ${lastGesture}` : "Gesture"}
          </button>
        </div>
      </aside>

      <div className="visi-editor__controls">
        <section className="card visi-card">
          <header className="visi-card__head">
            <span className="visi-card__title">Character</span>
            <span className="visi-card__hint">Any head fits any body</span>
          </header>

          <div className="visi-field">
            <span className="visi-field__label">Figure presets</span>
            <div className="visi-chips" role="group" aria-label="Figure presets">
              {FIGURES.map((figure) => (
                <button
                  key={figure.id}
                  type="button"
                  className="visi-chip"
                  aria-pressed={figureMatch?.id === figure.id}
                  title={`${figure.name}: ${HEAD_LABELS[figure.head]} on ${BODY_LABELS[figure.body]}`}
                  onClick={() => updateVisi({ head: figure.head, body: figure.body })}
                >
                  {figure.name}
                </button>
              ))}
            </div>
          </div>

          <div className="visi-field">
            <span className="visi-field__label">Head</span>
            <div className="visi-chips" role="group" aria-label="Head">
              {HEAD_NAMES.map((head) => (
                <button
                  key={head}
                  type="button"
                  className="visi-chip"
                  aria-pressed={visi.head === head}
                  onClick={() => updateVisi({ head })}
                >
                  {HEAD_LABELS[head]}
                </button>
              ))}
            </div>
          </div>

          <div className="visi-field">
            <span className="visi-field__label">Body</span>
            <div className="visi-chips" role="group" aria-label="Body">
              {BODY_NAMES.map((body) => (
                <button
                  key={body}
                  type="button"
                  className="visi-chip"
                  aria-pressed={visi.body === body}
                  onClick={() => updateVisi({ body })}
                >
                  {BODY_LABELS[body]}
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="card visi-card">
          <header className="visi-card__head">
            <span className="visi-card__title">Expression &amp; motion</span>
            <span className="visi-card__hint">Bloop options</span>
          </header>

          <div className="visi-field">
            <span className="visi-field__label">Resting mood</span>
            <div className="visi-chips" role="group" aria-label="Resting mood">
              {FEELING_NAMES.map((mood) => (
                <button
                  key={mood}
                  type="button"
                  className="visi-chip visi-chip--small"
                  aria-pressed={visi.resting_mood === mood}
                  title={FEELING_HINTS[mood]}
                  onClick={() => updateVisi({ resting_mood: mood })}
                >
                  {FEELING_LABELS[mood]}
                </button>
              ))}
            </div>
          </div>

          <div className="visi-slider-row">
            <div className="range-row__top">
              <span className="setting-row__title">Spikiness</span>
              <span className="range-row__value">
                {Math.round(visi.spikiness * 100)}% · how tall spikes &amp; sprouts stand
              </span>
            </div>
            <input
              className="range"
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={visi.spikiness}
              style={{ "--fill": `${visi.spikiness * 100}%` } as CSSProperties}
              aria-label="Spikiness"
              aria-valuetext={`${Math.round(visi.spikiness * 100)} percent`}
              onChange={(event) => updateVisi({ spikiness: Number(event.target.value) })}
            />
            <div className="range-row__ends" aria-hidden="true">
              <span>Smooth</span>
              <span>Spiky</span>
            </div>
          </div>

          <div className="visi-toggle-row">
            <span className="visi-toggle-row__text">
              <span className="setting-row__title">Ball while working</span>
              <span className="setting-row__desc">
                Let the figure gather into a ball during longer work; off keeps the figure visible.
              </span>
            </span>
            <Toggle
              checked={visi.ball_while_working}
              onChange={(next) => updateVisi({ ball_while_working: next })}
              label="Ball while working"
            />
          </div>

          <div className="visi-toggle-row">
            <span className="visi-toggle-row__text">
              <span className="setting-row__title">Follow pointer</span>
              <span className="setting-row__desc">
                Follow the in-window pointer whenever eye tracking is off or no gaze target is set.
              </span>
            </span>
            <Toggle
              checked={visi.follow_pointer}
              onChange={(next) => updateVisi({ follow_pointer: next })}
              label="Follow pointer"
            />
          </div>
        </section>

        <section className="card visi-card">
          <header className="visi-card__head">
            <span className="visi-card__title">Colours</span>
            <span className="visi-card__hint">Colour options</span>
          </header>

          <div className="visi-slider-row">
            <div className="range-row__top">
              <span className="setting-row__title">Colour wheel turn</span>
              <span className="range-row__value">{turn > 0 ? `+${turn}` : turn}°</span>
            </div>
            <input
              className="range"
              type="range"
              min={-180}
              max={180}
              step={1}
              value={turn}
              style={{ "--fill": `${((turn + 180) / 360) * 100}%` } as CSSProperties}
              aria-label="Colour wheel turn"
              aria-valuetext={`${turn} degrees`}
              onChange={(event) => updateVisi({ colour_turn: Number(event.target.value) })}
            />
            <div className="range-row__ends" aria-hidden="true">
              <span>-180°</span>
              <span>+180°</span>
            </div>
          </div>

          <div className="visi-colour-row">
            <span className="visi-toggle-row__text">
              <span className="setting-row__title">Tint all colours</span>
              <span className="setting-row__desc">Blend every feeling 35% towards one colour.</span>
            </span>
            <span className="visi-colour-row__controls">
              {tintEnabled && (
                <>
                  <input
                    type="color"
                    className="visi-colour"
                    value={visi.colour_tint}
                    aria-label="Tint colour"
                    onChange={(event) => updateVisi({ colour_tint: event.target.value })}
                  />
                  <code className="visi-colour__hex">{visi.colour_tint.toUpperCase()}</code>
                </>
              )}
              <Toggle
                checked={tintEnabled}
                onChange={(next) =>
                  updateVisi({ colour_tint: next ? lastTint.current || "#b9f5d8" : "" })
                }
                label="Tint all colours"
              />
            </span>
          </div>

          <div className="visi-divider" />

          <div className="visi-feeling-colour">
            <div className="visi-field visi-field--inline">
              <label className="visi-field__label" htmlFor="bloop-visi-colour-feeling">
                Feeling palette
              </label>
              <select
                id="bloop-visi-colour-feeling"
                className="visi-select"
                value={selectedFeeling}
                onChange={(event) => setSelectedFeeling(event.target.value as FeelingName)}
              >
                {FEELING_NAMES.map((name) => (
                  <option key={name} value={name}>
                    {FEELING_LABELS[name]}
                    {visi.feeling_colours[name]?.length ? " · custom" : ""}
                  </option>
                ))}
              </select>
            </div>

            {customPalette ? (
              <>
                <div className="visi-palette-row">
                  {paletteInputs.map((colour, index) => (
                    <label key={index} className="visi-palette-swatch">
                      <input
                        type="color"
                        className="visi-colour"
                        value={colour}
                        aria-label={`${FEELING_LABELS[selectedFeeling]} colour ${index + 1}`}
                        onChange={(event) => {
                          const next = [...paletteInputs];
                          next[index] = event.target.value;
                          setFeelingPalette(next);
                        }}
                      />
                      <span>{index === 0 ? "Crown" : index === 2 ? "Base" : "Middle"}</span>
                    </label>
                  ))}
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={() => setFeelingPalette(null)}
                  >
                    Use built-in
                  </button>
                </div>
                <p className="form-hint">
                  Replaces {FEELING_LABELS[selectedFeeling]}'s colours from the top of the head to the
                  bottom of the body. Colour wheel turn and tint are applied on top.
                </p>
              </>
            ) : (
              <div className="visi-palette-empty">
                <span className="form-hint">
                  {FEELING_LABELS[selectedFeeling]} uses Bloop's built-in colours.
                </span>
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() => setFeelingPalette([...FEELING_SEEDS[selectedFeeling]])}
                >
                  Customise
                </button>
              </div>
            )}
          </div>

          <div className="visi-card__actions">
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() =>
                updateVisi({ colour_turn: 0, colour_tint: "", feeling_colours: {} })
              }
            >
              <Icon name="reset" size={12} />
              Reset colours
            </button>
          </div>
        </section>

        <section className="card visi-card visi-card--footer">
          <div className="visi-card__footer-text">
            <span className="setting-row__title">Start over with Bloop's default look</span>
            <span className="setting-row__desc">
              Restores the Sprout figure (Big on Slight), calm resting mood, 34% spikes and built-in
              colours.
            </span>
          </div>
          <div className="visi-card__actions">
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() =>
                onSettings({ visi: { ...DEFAULT_VISI_SETTINGS, feeling_colours: {} } })
              }
            >
              <Icon name="reset" size={12} />
              Reset Bloop settings
            </button>
            <button type="button" className="btn btn--primary btn--sm" onClick={onBack}>
              <Icon name="chevronLeft" size={12} />
              Back to Settings
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
