export const VIEWS = ["timeline", "stories", "recall", "readiness", "missions"] as const;
export type View = (typeof VIEWS)[number];
