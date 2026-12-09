export const VIEWS = ["timeline", "checkin", "stories", "recall", "readiness", "promotion", "missions", "practice"] as const;
export type View = (typeof VIEWS)[number];
