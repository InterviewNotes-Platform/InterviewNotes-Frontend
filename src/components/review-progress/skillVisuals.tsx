import type { CSSProperties, JSX } from "react";

export type SkillVisual = {
   label: string;
   light: { text: string; mark: string; tint: string };
   dark: { text: string; mark: string; tint: string };
   kind: string;
};

/* Owner-approved skill marks A, 30 Dec 2026. The exact colours are fixed evidence identity, not valence:
   light values are text/mark/tint, then dark values. */
export const SKILL_VISUALS: Record<string, SkillVisual> = {
   problem_framing: { label: "Framing the problem", light: { text: "#814a5d", mark: "#a8748a", tint: "#f2e6e6" }, dark: { text: "#d3a9b6", mark: "#a67a8b", tint: "#35272a" }, kind: "scope" },
   estimation_and_scale: { label: "Estimation and scale", light: { text: "#475d73", mark: "#72879b", tint: "#e8eaea" }, dark: { text: "#b0bfcc", mark: "#7b8fa1", tint: "#2b2f32" }, kind: "size" },
   architecture: { label: "Architecture", light: { text: "#695439", mark: "#94795a", tint: "#efe7d8" }, dark: { text: "#cdb592", mark: "#988261", tint: "#332b20" }, kind: "split" },
   reliability_and_operations: { label: "Reliability and operations", light: { text: "#8c4a30", mark: "#b2755a", tint: "#f4e5da" }, dark: { text: "#d9a68e", mark: "#b27d66", tint: "#382820" }, kind: "fail" },
   trade_off_reasoning: { label: "Trade-off reasoning", light: { text: "#625072", mark: "#8d7c9d", tint: "#ece6ec" }, dark: { text: "#bfb0cb", mark: "#9484a3", tint: "#302a33" }, kind: "cost" },
   communication_and_structure: { label: "Communication and structure", light: { text: "#525f36", mark: "#7e8b5b", tint: "#eaebda" }, dark: { text: "#b7c195", mark: "#828f63", tint: "#2b2e20" }, kind: "talk" },
   data_and_storage: { label: "Data and storage", light: { text: "#24605e", mark: "#397875", tint: "#deeceb" }, dark: { text: "#94c6c3", mark: "#579290", tint: "#1f2f2e" }, kind: "store" },
   evaluation_and_metrics: { label: "Evaluation and metrics", light: { text: "#695204", mark: "#998039", tint: "#eee8d9" }, dark: { text: "#cdb982", mark: "#a8904e", tint: "#312b19" }, kind: "measured" },
   ml_formulation: { label: "ML formulation", light: { text: "#6a3767", mark: "#844c80", tint: "#f2e3f0" }, dark: { text: "#d9a8d5", mark: "#a770a4", tint: "#352534" }, kind: "divide" },
   object_modeling: { label: "Object modeling", light: { text: "#7f422e", mark: "#aa6550", tint: "#f6e4df" }, dark: { text: "#e6aa97", mark: "#b5735e", tint: "#392620" }, kind: "linked" },
   interface_design: { label: "Interface design", light: { text: "#15545a", mark: "#2c6b72", tint: "#deebed" }, dark: { text: "#94c5ca", mark: "#589399", tint: "#1f2e30" }, kind: "fit" },
   algorithmic_reasoning: { label: "Algorithmic reasoning", light: { text: "#714e00", mark: "#a37c35", tint: "#f0e7d9" }, dark: { text: "#d6b57f", mark: "#b48f4d", tint: "#342a19" }, kind: "choice" },
   correctness_reasoning: { label: "Correctness reasoning", light: { text: "#453c6f", mark: "#5a518a", tint: "#e8e7f5" }, dark: { text: "#b9b3e6", mark: "#8880ba", tint: "#2b2939" }, kind: "chain" },
   verification_reasoning: { label: "Verification reasoning", light: { text: "#385f4f", mark: "#608b79", tint: "#e1ebe7" }, dark: { text: "#a1c4b4", mark: "#7aa391", tint: "#232e29" }, kind: "cases" },
   implementation_quality: { label: "Implementation quality", light: { text: "#563c29", mark: "#6e513d", tint: "#efe7e2" }, dark: { text: "#d0b4a3", mark: "#9d7f6b", tint: "#322924" }, kind: "code" },
};

export function skillVisual(label: string): SkillVisual {
   return SKILL_VISUALS[label] ?? { label: label.replace(/_/g, " "), light: { text: "#53504d", mark: "#77716c", tint: "#eeebe7" }, dark: { text: "#d1cbc5", mark: "#8f8983", tint: "#2c2927" }, kind: "plain" };
}

const markFill = { fill: "var(--skill-mark-current, currentColor)", fillOpacity: 0.38 } as const;

function shape(kind: string): JSX.Element {
   switch (kind) {
      case "scope":
         return <>
            <circle cx="32" cy="32" r="10" {...markFill} />
            <path d="M8 20V8h12M44 8h12v12M56 44v12H44M20 56H8V44M32 14v8M32 42v8M14 32h8M42 32h8" />
         </>;
      case "size":
         return <>
            <rect x="8" y="38" width="14" height="18" rx="2" {...markFill} />
            <rect x="25" y="24" width="14" height="32" rx="2" />
            <rect x="42" y="8" width="14" height="48" rx="2" {...markFill} />
         </>;
      case "split":
         return <>
            <rect x="22" y="6" width="20" height="16" rx="4" {...markFill} />
            <rect x="6" y="42" width="20" height="16" rx="4" />
            <rect x="38" y="42" width="20" height="16" rx="4" {...markFill} />
            <path d="M32 22v10M16 42V32h32v10" />
         </>;
      case "fail":
         return <>
            <path d="M6 34a26 26 0 0 1 52 0z" {...markFill} />
            <path d="M32 4v4M32 34v18a6 6 0 0 0 12 0M20 34c0-12 6-22 12-26 6 4 12 14 12 26" />
         </>;
      case "cost":
         return <>
            <path d="M32 8v48M20 56h24M12 18h40M12 18L4 38M12 18l8 20M52 18l-8 20M52 18l8 20" />
            <path d="M4 38a8 8 0 0 0 16 0zM44 38a8 8 0 0 0 16 0z" {...markFill} />
         </>;
      case "talk":
         return <>
            <path d="M6 10h34v22H22l-9 8v-8H6z" {...markFill} />
            <path d="M46 24h12v22h-6v8l-9-8H28v-6" />
         </>;
      case "store":
         return <>
            <path d="M12 16v32c0 5 9 8 20 8s20-3 20-8V16" {...markFill} />
            <ellipse cx="32" cy="16" rx="20" ry="8" />
            <path d="M12 32c0 5 9 8 20 8s20-3 20-8" />
         </>;
      case "measured":
         return <>
            <rect x="12" y="30" width="40" height="26" rx="4" {...markFill} />
            <path d="M12 8v14M52 8v14M12 15h40M19 10l-6 5 6 5M45 10l6 5-6 5" />
         </>;
      case "divide":
         return <>
            <path d="M30 5c-12 16 16 38 4 54" />
            <circle cx="12" cy="20" r="7" {...markFill} />
            <circle cx="16" cy="45" r="7" {...markFill} />
            <path d="M47 11l8 8-8 8-8-8zM52 36l8 8-8 8-8-8z" />
         </>;
      case "linked":
         return <>
            <rect x="5" y="7" width="26" height="24" rx="4" {...markFill} />
            <path d="M5 16h26M31 21h15v12" />
            <rect x="33" y="33" width="26" height="24" rx="4" />
            <path d="M33 42h26" />
         </>;
      case "fit":
         return <>
            <path d="M5 12h20v12a8 8 0 0 1 0 16v12H5z" {...markFill} />
            <path d="M39 12h20v40H39V40a8 8 0 0 0 0-16z" />
         </>;
      case "choice":
         return <>
            <path d="M32 5l14 14-14 14-14-14z" {...markFill} />
            <path d="M18 19H9v22M46 19h9v22M3 36l6 7 6-7M49 36l6 7 6-7M4 56h10M50 56h10" />
         </>;
      case "chain":
         return <>
            <rect x="3" y="17" width="27" height="30" rx="13" {...markFill} />
            <rect x="34" y="17" width="27" height="30" rx="13" {...markFill} />
            <path d="M18 32h28" />
         </>;
      case "cases":
         return <>
            <circle cx="11" cy="12" r="6" {...markFill} />
            <circle cx="11" cy="32" r="6" {...markFill} />
            <circle cx="11" cy="52" r="6" {...markFill} />
            <path d="M25 12h16M25 32h10M25 52h16M49 6h8v52h-8" />
         </>;
      case "code":
         return <>
            <path d="M19 7c-8 0-9 4-9 12s-1 13-6 13c5 0 6 5 6 13s1 12 9 12" />
            <rect x="25" y="8" width="33" height="12" rx="5" {...markFill} />
            <path d="M34 32h22M28 50h18" />
         </>;
      default: return <circle cx="32" cy="32" r="24" />;
   }
}

export function SkillMark({ label, className = "h-5 w-5" }: { label: string; className?: string }) {
   const visual = skillVisual(label);
   return (
      <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false" className={className} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
         {shape(visual.kind)}
      </svg>
   );
}

export function skillInlineStyle(label: string) {
   const visual = skillVisual(label);
   return {
      "--skill-text-light": visual.light.text,
      "--skill-mark-light": visual.light.mark,
      "--skill-tint-light": visual.light.tint,
      "--skill-text-dark": visual.dark.text,
      "--skill-mark-dark": visual.dark.mark,
      "--skill-tint-dark": visual.dark.tint,
   } as CSSProperties;
}

/* One shared neutral Problem picture required by B1 v1. It is decorative and carries no category,
   progress, quality or Problem identity. */
export function ProblemPicture({ className = "h-10 w-10" }: { className?: string }) {
   return (
      <svg viewBox="0 0 64 64" aria-hidden="true" className={className} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
         <rect x="12" y="8" width="40" height="48" rx="6" fill="currentColor" opacity="0.08" stroke="currentColor" />
         <path d="M21 21h22M21 30h14" />
         <circle cx="24" cy="43" r="3" fill="currentColor" opacity="0.32" />
         <circle cx="40" cy="43" r="3" fill="currentColor" opacity="0.32" />
         <path d="M27 43h10" />
      </svg>
   );
}
