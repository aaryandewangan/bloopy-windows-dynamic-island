import type { BloopState, TCTabId } from "./TCPanel";
import { Orb } from "./Orb";
import { TCIcon } from "./icons";
import { Performance } from "./TCPerf";
import { TCGoogleCalendar } from "./TCGoogleCalendar";
import { TCNotifications } from "./TCNotifications";

type Props = { tab: TCTabId; b: BloopState };
export function TCSimple({ tab, b }: Props) {
  if (tab === "performance") return <Performance b={b} />;
  if (tab === "privacy") return <Privacy b={b} />;
  if (tab === "calendar") return <TCGoogleCalendar b={b} />;
  return <TCNotifications b={b} />;
}
function Privacy({ b }: { b: BloopState }) {
  const mic = b.devices.microphone;
  const cam = b.devices.camera;
  return (
    <div className="tc-page">
      <div className="tc-page__head"><Orb size={64} mood={mic || cam ? "surprised" : "idle"} /><div><h1>Privacy</h1><p>Camera and microphone, checked on this PC</p></div></div>
      <div className="tc-grid2">
        <div className="tc-bigcard" data-on={mic}><TCIcon name="mic" size={24} /><b>{mic ? "Microphone in use" : "Microphone is free"}</b><small>{mic ? "An app is capturing right now." : "Nothing is listening."}</small><span className="tc-pillstate" data-on={mic}>{mic ? "Live" : "Off"}</span></div>
        <div className="tc-bigcard" data-on={cam}><TCIcon name="camera" size={24} /><b>{cam ? "Camera in use" : "Camera is free"}</b><small>{cam ? "An app is capturing right now." : "Nothing is watching."}</small><span className="tc-pillstate" data-on={cam}>{cam ? "Live" : "Off"}</span></div>
      </div>
      <p className="tc-note">Read from Windows' own privacy registry. Bloop never records, stores or uploads camera or microphone frames.</p>
    </div>
  );
}
