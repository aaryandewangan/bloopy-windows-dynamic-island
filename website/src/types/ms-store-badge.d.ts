import type { DetailedHTMLProps, HTMLAttributes } from "react";

declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      "ms-store-badge": DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement> & {
        productid?: string;
        "window-mode"?: string;
        theme?: string;
        size?: string;
        language?: string;
        animation?: string;
      };
    }
  }
}
