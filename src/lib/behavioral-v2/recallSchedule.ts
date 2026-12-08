import type { RecallOutcome } from "./types";

/** The spec's transparent deterministic schedule; the outcome itself is never stored. */
export function nextRecallSchedule(intervalDays: number, ease: number, outcome: RecallOutcome): [number, number] {
   let interval: number;
   let nextEase: number;
   if (outcome === "again") {
      interval = 1;
      nextEase = ease - 0.2;
   } else if (outcome === "hard") {
      interval = Math.ceil(intervalDays * 1.2);
      nextEase = ease - 0.15;
   } else if (outcome === "good") {
      interval = intervalDays === 1 ? 3 : Math.ceil(intervalDays * ease);
      nextEase = ease;
   } else {
      interval = Math.ceil(intervalDays * ease * 1.3);
      nextEase = ease + 0.15;
   }
   return [Math.min(365, Math.max(1, interval)), Math.round(Math.min(3.3, Math.max(1.3, nextEase)) * 100) / 100];
}
