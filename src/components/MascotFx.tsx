/** Decorative accessories drawn over the visi canvas (pure CSS, aria-hidden). */
export function MascotFx() {
  return (
    <div className="blob__fx" aria-hidden="true">
      <span className="blob__note n1">♪</span>
      <span className="blob__note n2">♫</span>
      <span className="blob__note n3">♪</span>
      <span className="blob__glyph g-bolt">⚡</span>
      <span className="blob__glyph g-zzz">z</span>
      <span className="blob__glyph g-alert">!</span>
      <span className="blob__glyph g-spark">✦</span>
      <i className="blob__waves" />
    </div>
  );
}
