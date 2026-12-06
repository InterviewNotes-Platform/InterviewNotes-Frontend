export const VIEWS = ["timeline", "stories", "readiness"] as const;
export type View = (typeof VIEWS)[number];
