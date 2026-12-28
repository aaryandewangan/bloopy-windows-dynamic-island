"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";

export const SHA256 =
  "b884acce1cec8c2c3e14ae33eda402d6909e95c25573583035203537bb3c2eda";

export function CopyHash() {
  const [copied, setCopied] = useState(false);

  const fallbackCopy = () => {
    const area = document.createElement("textarea");
    area.value = SHA256;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(SHA256);
      setCopied(true);
    } catch {
      setCopied(fallbackCopy());
    }
    window.setTimeout(() => setCopied(false), 2200);
  };

  return (
    <button
      type="button"
      className="dl-hash__copy"
      onClick={copy}
      aria-label={copied ? "SHA-256 copied to clipboard" : "Copy SHA-256 checksum"}
    >
      {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
      <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
    </button>
  );
}
