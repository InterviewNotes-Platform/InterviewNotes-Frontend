export const VIEWS = ["timeline", "checkin", "stories", "recall", "readiness", "promotion", "missions"] as const;
export type View = (typeof VIEWS)[number];
