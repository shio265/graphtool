"use client";

import { animate, onScroll, spring } from "animejs";
import { SPRING_PRESETS } from "morphicons";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { retainRemovedCurves } from "./curve-presence";
import { interpolateGraphCurves } from "./graph-transition";
import type { GraphCurve, Model } from "./types";
import { animateDom, readDomTranslation, type DomMotion } from "./dom-motion";
import { curveRevealClip, readCurveReveal } from "./curve-reveal";
import { observeMotion } from "./motion-lifecycle";

export function motionDuration(duration: number): number {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : duration;
}

export function useIconMorphProgress(active: boolean) {
  const [progress, setProgress] = useState(active ? 1 : 0);
  const current = useRef({ value: active ? 1 : 0 });
  useLayoutEffect(() => {
    const position = current.current;
    const target = active ? 1 : 0;
    if (position.value === target) return;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const smooth = SPRING_PRESETS.smooth;
    const smoothSpring = spring({ stiffness: smooth.k, damping: smooth.c, mass: 1 });
    // Morphicons owns the shape; animejs drives its controlled progress with
    // the same smooth physics, playing twice as fast without changing damping.
    const animation = animate(position, {
      value: target, playbackRate: 2,
      ease: preference.matches ? "linear" : smoothSpring,
      duration: preference.matches ? 0 : smoothSpring.duration,
      onUpdate: () => setProgress(position.value),
      onComplete: () => { position.value = target; setProgress(target); },
    });
    const reduce = () => { if (preference.matches) animation.complete(); };
    preference.addEventListener("change", reduce);
    return () => { animation.pause(); preference.removeEventListener("change", reduce); };
  }, [active]);
  return progress;
}

export function useCurvePresence(curves: GraphCurve[]) {
  const [state, setState] = useState(() => ({ previous: curves, exiting: [] as GraphCurve[] }));
  let exiting = state.exiting;
  if (state.previous !== curves) {
    exiting = retainRemovedCurves(state.previous, curves, exiting);
    setState({ previous: curves, exiting });
  }
  const activeCurveIds = useMemo(() => new Set(curves.map((curve) => curve.id)), [curves]);
  const finishExit = useCallback((id: string) => {
    setState((previous) => previous.exiting.some((curve) => curve.id === id)
      ? { ...previous, exiting: previous.exiting.filter((curve) => curve.id !== id) }
      : previous);
  }, []);
  return { renderedCurves: [...curves, ...exiting], activeCurveIds, finishExit };
}

export function useCurveReveal(ref: RefObject<SVGRectElement | null>, pathRef: RefObject<SVGPathElement | null>, present: boolean, width: number, curveId: string, onExit: (id: string) => void) {
  const progress = useRef({ value: 0 });
  useLayoutEffect(() => {
    const rectangle = ref.current;
    const path = pathRef.current;
    if (!rectangle || !path) return;
    const current = progress.current;
    const target = present ? 1 : 0;
    const update = () => rectangle.setAttribute("width", String(width * current.value));
    const complete = () => {
      current.value = target;
      update();
      // Return to the SVG clip at rest, including reduced-motion completion.
      path.style.removeProperty("clip-path");
      if (!present) onExit(curveId);
    };
    const duration = motionDuration(present ? 500 : 300) * Math.abs(target - current.value);
    if (!duration) { complete(); return; }
    if (typeof path.animate === "function" && typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("clip-path", curveRevealClip(0, width))) {
      // CSS basic shapes can use WAAPI; SVG clipPath geometry still needs JS.
      // The view-box reference keeps reveal speed independent of curve bounds,
      // smoothing and zoom, and preserves dashed target strokes.
      rectangle.setAttribute("width", String(width));
      try {
        const animation = animateDom(path, {
          from: { "clip-path": curveRevealClip(current.value, width) },
          to: { "clip-path": curveRevealClip(target, width) },
          midpoint: { "clip-path": curveRevealClip((current.value + target) / 2, width) },
          duration, ease: "inOutCubic", onComplete: complete,
        });
        return () => {
          animation.cancel();
          current.value = readCurveReveal(getComputedStyle(path).clipPath, width, current.value);
        };
      } catch {
        // Some implementations expose WAAPI/CSS shapes but reject SVG effects.
        // Continue with the original SVG geometry animation below.
      }
    }
    path.style.removeProperty("clip-path");
    update();
    // Resume from the current reveal when a fast re-selection interrupts exit.
    const animation = animate(current, { value: target, duration, ease: "inOutCubic", onUpdate: update, onComplete: complete });
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const reduce = () => { if (preference.matches) animation.complete(); };
    preference.addEventListener("change", reduce);
    return () => { animation.pause(); preference.removeEventListener("change", reduce); };
  }, [ref, pathRef, present, width, curveId, onExit]);
}

export function useAnimatedRange(from: number, to: number, duration = 700): [number, number] {
  // Domain interpolation updates paths, ticks and hit testing together. These
  // JS object values cannot be offloaded to WAAPI like the curve reveal can.
  const [range, setRange] = useState<[number, number]>([from, to]);
  const values = useRef({ low: from, high: to });
  // The editor mutes callbacks when applying edits, so setters publish the
  // preview even while paused, rather than relying on onUpdate.
  const current = useRef({
    get low() { return values.current.low; },
    set low(value: number) { values.current.low = value; setRange([value, values.current.high]); },
    get high() { return values.current.high; },
    set high(value: number) { values.current.high = value; setRange([values.current.low, value]); },
  });
  useEffect(() => {
    if (values.current.low === from && values.current.high === to) return;
    const animation = animate(current.current, {
      id: "Graph zoom",
      low: from, high: to, duration, ease: "inOutQuad",
    });
    return observeMotion(animation);
  }, [from, to, duration]);
  return range;
}

export function useAnimatedGraphView(curves: GraphCurve[], baselineKey: string | null, low: number, high: number) {
  const [view, setView] = useState(() => ({ curves, low, high, transforming: false }));
  const current = useRef(view);
  const baseline = useRef(baselineKey);
  const animation = useRef<ReturnType<typeof animate> | null>(null);
  const progress = useRef(0);
  const render = useRef<(value: number) => void>(() => {});
  const position = useRef({
    get progress() { return progress.current; },
    set progress(value: number) { progress.current = value; render.current(value); },
  });
  const finishBaseline = useCallback(() => {
    if (current.current.transforming) animation.current?.complete();
  }, []);

  useLayoutEffect(() => {
    const source = current.current;
    const transforming = baseline.current !== baselineKey || source.transforming;
    baseline.current = baselineKey;
    const publish = (value: number) => {
      const next = {
        curves: transforming ? interpolateGraphCurves(source.curves, curves, value) : curves,
        low: value === 1 ? low : source.low + (low - source.low) * value,
        high: value === 1 ? high : source.high + (high - source.high) * value,
        transforming: transforming && value < 1,
      };
      current.current = next;
      setView(next);
    };
    render.current = publish;
    if (!transforming && source.low === low && source.high === high) {
      progress.current = 1;
      publish(1);
      return;
    }
    // Curves and the Y domain share one clock: no final geometry in the old
    // coordinate system, and interrupted baselines resume from the visible frame.
    progress.current = 0;
    const controller = animate(position.current, {
      id: "Graph baseline and gain",
      progress: { from: 0, to: 1 }, duration: 400, ease: "inOut(2)",
    });
    animation.current = controller;
    return observeMotion(controller);
  }, [curves, baselineKey, low, high]);

  return { ...view, finishBaseline };
}

export function useDrawerMotion(ref: RefObject<HTMLElement | null>, focused: "primary" | "secondary") {
  const position = useRef({ mobile: false });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const current = position.current;
    let stop: (() => void) | undefined;
    const update = (animateChange: boolean) => {
      stop?.();
      if (window.innerWidth > 1000) { current.mobile = false; element.style.transform = ""; return; }
      const expanded = window.innerWidth * 0.44 + 92;
      const destination = focused === "secondary" ? expanded : expanded + element.offsetHeight - 84;
      // Match the server-rendered CSS before paint; mounting/resizing is not a drawer gesture.
      const instant = !animateChange || !current.mobile;
      current.mobile = true;
      // Read the actual displayed transform, including an interrupted native
      // animation; never start a gesture from an old numeric destination.
      const start = readDomTranslation(element, "y");
      if (instant || Math.abs(start - destination) < 0.001) {
        element.style.transform = `translateY(${destination}px)`;
        return;
      }
      const animation = animate(element, {
        id: "Mobile drawer",
        translateY: { from: start, to: destination },
        duration: 400, ease: "out(3)",
      });
      stop = observeMotion(animation);
    };
    update(true);
    const resize = () => update(false);
    window.addEventListener("resize", resize);
    return () => { stop?.(); window.removeEventListener("resize", resize); };
  }, [ref, focused]);
}

export function useListMotion(ref: RefObject<HTMLDivElement | null>, selected: string) {
  const previous = useRef(selected);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const changed = previous.current !== selected;
    previous.current = selected;
    let stop: (() => void) | undefined;
    const update = (animateChange: boolean) => {
      stop?.();
      const wide = window.innerWidth >= 1500 && window.innerWidth / window.innerHeight >= 2;
      const destination = selected === "brands" && !wide ? Math.max(0, element.offsetWidth - 60) : 0;
      const start = readDomTranslation(element, "x");
      if (!animateChange || Math.abs(start - destination) < 0.001) {
        element.style.transform = `translateX(${destination}px)`;
        return;
      }
      const animation = animate(element, {
        id: "Brands and models slide",
        translateX: { from: start, to: destination },
        duration: 300, ease: "out(3)",
      });
      stop = observeMotion(animation);
    };
    update(changed);
    const resize = () => update(false);
    window.addEventListener("resize", resize);
    return () => { stop?.(); window.removeEventListener("resize", resize); };
  }, [ref, selected]);
}

export function useModelListReveal(ref: RefObject<HTMLDivElement | null>, revealKey: number, models: Model[]) {
  useLayoutEffect(() => {
    const list = ref.current;
    if (!list) return;
    list.scrollTop = 0;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (preference.matches) return;

    // Events owns visibility/scroll listeners; create CSS animations only when
    // rows enter this scroller, never hundreds of paused native animations.
    const bounds = list.getBoundingClientRect();
    const items = [...list.querySelectorAll<HTMLElement>(".phone-item")];
    const visible = items.filter((item) => {
      const row = item.getBoundingClientRect();
      return row.bottom > bounds.top && row.top < bounds.bottom;
    });
    const animations = new Set<DomMotion>();
    const reveal = (item: HTMLElement) => {
      const animation = animateDom(item, {
        from: { opacity: "0", transform: "translateY(-12px)" },
        to: { opacity: "1", transform: "translateY(0px)" }, duration: 400, ease: "outCubic",
        onComplete: (animation) => { animation.revert(); animations.delete(animation); },
      });
      if (animation.engine !== "none") animations.add(animation);
    };
    // The first viewport stays static; only rows reached by scrolling reveal.
    const initiallyVisible = new Set(visible);
    const observers = items.filter((item) => !initiallyVisible.has(item)).map((item) => onScroll({
      container: list, target: item, repeat: false, sync: false,
      onEnter: (observer) => { observer.revert(); reveal(item); },
    }));
    // Stop observing and restore reused rows before filtering or unmounting.
    const cleanup = () => {
      observers.forEach((observer) => observer.revert());
      animations.forEach((animation) => animation.revert());
      animations.clear();
      preference.removeEventListener("change", reduce);
    };
    const reduce = () => { if (preference.matches) cleanup(); };
    preference.addEventListener("change", reduce);
    return cleanup;
  }, [ref, revealKey, models]);
}

export function useSelectorPanelMotion(ref: RefObject<HTMLDivElement | null>, showEqualizer: boolean) {
  const previous = useRef(showEqualizer);
  useLayoutEffect(() => {
    const track = ref.current;
    if (!track) return;
    const changed = previous.current !== showEqualizer;
    previous.current = showEqualizer;
    const target = showEqualizer ? 1 : 0;
    // The track is twice the viewport width; percentages also track resizes.
    const distance = track.getBoundingClientRect().width / 2;
    const progress = distance ? Math.min(1, Math.max(0, -readDomTranslation(track, "x") / distance)) : target;
    const remaining = Math.abs(target - progress);
    if (!changed || !remaining) {
      track.style.transform = `translateX(${-50 * target}%)`;
      return;
    }
    const animation = animate(track, {
      id: "Equalizer panel slide",
      translateX: { from: `${-50 * progress}%`, to: `${-50 * target}%` },
      duration: 360, ease: "inOut(3)",
      playbackRate: remaining ? 1 / remaining : 1,
    });
    return observeMotion(animation);
  }, [ref, showEqualizer]);
}

export function useHeightMotion(ref: RefObject<HTMLDivElement | null>, contentRef: RefObject<HTMLElement | null>, open: boolean, contentKey?: number | null) {
  const previous = useRef({ open, contentKey });
  useLayoutEffect(() => {
    const element = ref.current;
    const content = contentRef.current;
    if (!element || !content) return;
    const changed = previous.current.open !== open || previous.current.contentKey !== contentKey;
    previous.current = { open, contentKey };

    let stop: (() => void) | undefined;
    let targetHeight = -1;
    const update = (animateChange: boolean) => {
      // Measure the intrinsic content, not the clipped/collapsed outer panel.
      const height = open ? Math.ceil(content.getBoundingClientRect().height) : 0;
      if (height === targetHeight) return;
      targetHeight = height;
      stop?.();
      const start = parseFloat(getComputedStyle(element).height);
      if (Math.abs(start - height) < 0.001) {
        element.style.height = `${height}px`;
        return;
      }
      if (!animateChange) {
        // Keep passive content resizing smooth without registering an editor
        // track before the user has opened or changed the guide.
        const motion = animateDom(element, {
          from: { height: `${start}px` }, to: { height: `${height}px` },
          midpoint: { height: `${(start + height) / 2}px` },
          duration: motionDuration(300), ease: "inOutCubic",
        });
        stop = () => motion.cancel();
        return;
      }
      // Animate actual layout height so every following section, including
      // Targets, moves continuously even when switching to shorter content.
      const animation = animate(element, {
        id: "Frequency guide expand",
        height: { from: `${start}px`, to: `${height}px` },
        duration: 300, ease: "inOut(3)",
      });
      stop = observeMotion(animation);
    };

    update(changed);
    const observer = new ResizeObserver(() => update(false));
    observer.observe(content);
    return () => { observer.disconnect(); stop?.(); };
  }, [ref, contentRef, open, contentKey]);
}
