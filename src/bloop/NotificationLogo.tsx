import { useEffect, useState } from "react";
import { BloopIcon } from "./icons";

interface NotificationLogoProps {
  logo: string;
  app: string;
  className?: string;
  iconSize?: number;
}

/**
 * Real app icon for a notification, inside the existing badge box. Falls back
 * to the app initial (or a bell when the app name is empty) when Windows did
 * not supply a logo or the image fails to decode.
 */
export function NotificationLogo({ logo, app, className, iconSize = 16 }: NotificationLogoProps) {
  const src = logo.trim();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [src]);
  const initial = app.trim().charAt(0).toUpperCase();
  const showImage = src.length > 0 && !failed;
  return (
    <span
      className={`${className ?? ""} bloop-logo`}
      data-image={showImage ? "true" : undefined}
      aria-hidden="true"
    >
      {showImage ? (
        <img src={src} alt="" draggable={false} onError={() => setFailed(true)} />
      ) : initial ? (
        <b>{initial}</b>
      ) : (
        <BloopIcon name="bell" size={iconSize} />
      )}
    </span>
  );
}
