export const VIEWS = ["room", "practice", "readiness", "timeline", "stories", "missions", "recall", "checkin", "promotion"] as const;
export type View = (typeof VIEWS)[number];
