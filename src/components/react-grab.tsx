"use client";

import Script from "next/script";
import { useSyncExternalStore } from "react";

const subscribe = () => () => {};
const serverSnapshot = () => false;
const clientSnapshot = () => process.env.NODE_ENV === "development" && Reflect.get(window, "__ANIMEJS_EDITOR_WORKSPACE__") !== true;

export function ReactGrab() {
  // Render nothing during SSR/hydration. In the workspace, never mount Script:
  // unmounting an already-mounted next/script would not cancel its lazy load.
  const enabled = useSyncExternalStore(subscribe, clientSnapshot, serverSnapshot);
  if (process.env.NODE_ENV !== "development" || !enabled) return null;
  return <Script src="//unpkg.com/react-grab/dist/index.global.js" crossOrigin="anonymous" strategy="lazyOnload" />;
}
