export const VIEWS = ["timeline", "stories", "readiness", "missions"] as const;
export type View = (typeof VIEWS)[number];
