import type { JSAnimation } from "animejs";

// remove reduced-motion handling when it rewrites a duration.
export function observeMotion(animation: JSAnimation, instant = false) {
  const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
  let settleFrame: number | undefined;
  const complete = () => {
    animation.complete();
    if (process.env.NODE_ENV === "development" && Reflect.get(window, "__ANIMEJS_EDITOR_WORKSPACE__") === true) {
      // editor initializes
      if (settleFrame !== undefined) cancelAnimationFrame(settleFrame);
      settleFrame = requestAnimationFrame(() => {
        settleFrame = undefined;
        animation.complete();
      });
    }
  };
  const reduce = () => { if (preference.matches) complete(); };
  if (instant || preference.matches) complete();
  preference.addEventListener("change", reduce);
  return () => {
    // preserve the displayed frame
    animation.pause();
    if (settleFrame !== undefined) cancelAnimationFrame(settleFrame);
    preference.removeEventListener("change", reduce);
  };
}
