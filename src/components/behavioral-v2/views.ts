export const VIEWS = ["timeline", "stories", "recall", "readiness", "missions", "practice"] as const;
export type View = (typeof VIEWS)[number];
