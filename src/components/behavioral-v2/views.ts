export const VIEWS = ["room", "readiness", "timeline", "stories", "missions", "recall", "checkin", "promotion", "data"] as const;
export type View = (typeof VIEWS)[number];
