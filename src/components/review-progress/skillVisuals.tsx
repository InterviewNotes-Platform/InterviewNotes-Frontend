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

function shape(kind: string): JSX.Element {
   switch (kind) {
      case "scope": return <><circle cx="12" cy="12" r="6" /><path d="M12 2v4M12 18v4M2 12h4M18 12h4" /></>;
      case "size": return <><path d="M4 19V5" /><path d="M4 19h16" /><path d="M7 15h4M7 11h8M7 7h12" /></>;
      case "split": return <><circle cx="6" cy="6" r="2.5" /><circle cx="18" cy="6" r="2.5" /><circle cx="12" cy="18" r="2.5" /><path d="M8 7.5l2.5 8M16 7.5l-2.5 8" /></>;
      case "fail": return <><path d="M5 17h14" /><path d="M7 17V7l5 4 5-6v12" /></>;
      case "cost": return <><circle cx="7" cy="12" r="4" /><circle cx="17" cy="12" r="4" /></>;
      case "talk": return <><path d="M5 5h14v10H9l-4 4z" /><path d="M8 9h8M8 12h5" /></>;
      case "store": return <><ellipse cx="12" cy="6" rx="7" ry="3" /><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6" /><path d="M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3" /></>;
      case "measured": return <><path d="M5 19h14" /><path d="M7 15V9M12 15V5M17 15v-4" /></>;
      case "divide": return <><circle cx="7" cy="7" r="3" /><circle cx="17" cy="17" r="3" /><path d="M5 19L19 5" /></>;
      case "linked": return <><rect x="4" y="5" width="8" height="8" rx="1" /><rect x="12" y="11" width="8" height="8" rx="1" /></>;
      case "fit": return <><path d="M4 8h8v8H4z" /><path d="M12 12h8v8h-8z" /><path d="M12 8h8v4h-8" /></>;
      case "choice": return <><circle cx="12" cy="5" r="2" /><circle cx="6" cy="18" r="2" /><circle cx="18" cy="18" r="2" /><path d="M11 7l-4 9M13 7l4 9" /></>;
      case "chain": return <><path d="M9 7l-3 3 3 3M15 7l3 3-3 3" /><path d="M8 12h8" /></>;
      case "cases": return <><rect x="5" y="5" width="14" height="14" rx="2" /><path d="M8 9h8M8 12h8M8 15h5" /></>;
      case "code": return <><path d="M8 7l-4 5 4 5M16 7l4 5-4 5M13 5l-2 14" /></>;
      default: return <circle cx="12" cy="12" r="7" />;
   }
}

export function SkillMark({ label, className = "h-5 w-5" }: { label: string; className?: string }) {
   const visual = skillVisual(label);
   return (
      <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
         <title>{visual.label}</title>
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
