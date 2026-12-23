/** The paste-back feature is behind default-off NEXT_PUBLIC_PRACTICE_PASTEBACK_ENABLED (contract §7):
    no control, copy generation side effect or browser-storage write exists while it is off. */
export function pastebackEnabled(): boolean {
    return process.env.NEXT_PUBLIC_PRACTICE_PASTEBACK_ENABLED === "true";
}
