import { STORE_ID, STORE_URL } from "../lib/site";

const BADGE_IMG = "https://get.microsoft.com/images/en-us%20light.svg";
const BADGE_SCRIPT = "https://get.microsoft.com/badge/ms-store-badge.bundled.js";

/** Static Microsoft Store badge: remote SVG inside a plain link, no script. */
export function StoreBadgeStatic({ className = "" }: { className?: string }) {
  return (
    <a
      className={`store-badge${className ? ` ${className}` : ""}`}
      href={STORE_URL}
      target="_blank"
      rel="noopener noreferrer"
    >
      <img src={BADGE_IMG} width={200} alt="Get Bloop from the Microsoft Store" />
    </a>
  );
}

/** Official animated Store badge: module script boots the ms-store-badge element. */
export function StoreBadgeAnimated() {
  return (
    <div className="ms-badge">
      <script type="module" src={BADGE_SCRIPT} />
      <ms-store-badge
        productid={STORE_ID}
        window-mode="full"
        theme="auto"
        size="large"
        language="en-us"
        animation="on"
      />
    </div>
  );
}
