export const VIEWS = ["timeline", "checkin", "stories", "recall", "readiness", "missions", "practice"] as const;
export type View = (typeof VIEWS)[number];
