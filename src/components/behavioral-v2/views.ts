export const VIEWS = ["timeline", "stories", "readiness", "missions", "practice"] as const;
export type View = (typeof VIEWS)[number];
