/** The Behavioral V2 prototype lab: synthetic data only, off unless explicitly enabled for a local or preview build. */
export function behavioralLabEnabled(): boolean {
    return process.env.NEXT_PUBLIC_BEHAVIORAL_LAB_ENABLED === "true";
}
