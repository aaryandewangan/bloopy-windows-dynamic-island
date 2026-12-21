interface ActivityIndicatorProps {
  /** Equalizer bars while music is playing, a soft pulsing dot otherwise. */
  playing: boolean;
  sleepy?: boolean;
}

/** Tiny trailing indicator in the compact pill that signals what Bloop is up to. */
export function ActivityIndicator({ playing, sleepy = false }: ActivityIndicatorProps) {
  if (playing) {
    return (
      <span className="indicator indicator--bars" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
    );
  }
  return (
    <span
      className={`indicator indicator--dot${sleepy ? " indicator--sleepy" : ""}`}
      aria-hidden="true"
    />
  );
}
