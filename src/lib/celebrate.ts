const FALLBACK = ["#486b8f", "#f2db8c", "#30a2ff", "#fdb517", "#93c5fd"];
const TOKENS = ["--primary", "--gold", "--chart-1", "--chart-3", "--chart-5"];

function palette(): string[] {
   const style = getComputedStyle(document.documentElement);
   const colors = TOKENS.map((token) => style.getPropertyValue(token).trim()).filter((value) => /^#[0-9a-f]{3,8}$/i.test(value));
   return colors.length ? colors : FALLBACK;
}

/**
 * A short burst of paper confetti from `from` (the control that was pressed), when something is marked complete.
 * Nothing runs for a reader who prefers reduced motion, and a failure to animate is never the page's failure.
 */
export async function celebrateCompletion(from?: Element | null): Promise<void> {
   if (typeof window === "undefined" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
   const rect = from?.getBoundingClientRect();
   const origin = rect && window.innerWidth && window.innerHeight
      ? { x: (rect.left + rect.width / 2) / window.innerWidth, y: (rect.top + rect.height / 2) / window.innerHeight }
      : { x: 0.5, y: 0.6 };
   try {
      const { default: confetti } = await import("canvas-confetti");
      await confetti({ particleCount: 90, spread: 75, startVelocity: 36, ticks: 180, scalar: 0.9, origin, colors: palette(), shapes: ["square", "circle"], zIndex: 100, disableForReducedMotion: true });
   } catch {
      // Decoration only.
   }
}
