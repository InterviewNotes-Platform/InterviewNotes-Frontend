export type TrafficKind = "document" | "rsc" | "other";

export interface TrafficResponse {
   url: string;
   kind: TrafficKind;
   /** null when a document or RSC body could not be read. */
   text: string | null;
   prefetch?: boolean;
}

export interface UnfinishedResponse {
   url: string;
   kind: TrafficKind;
   prefetch?: boolean;
}

export interface IncompleteAcknowledgement {
   /** Why this response is not security evidence for the test, such as an intentionally abandoned slow navigation. */
   reason: string;
   matches(entry: UnfinishedResponse): boolean;
}

export interface ConsoleErrorAcknowledgement {
   /** Why this console error is expected, such as the browser logging the intentionally failed read the test scripted. */
   reason: string;
   matches(error: string): boolean;
}

export interface TrafficScanInput {
   serverOnlyOrigins: readonly string[];
   previewTokens: readonly string[];
   requests: readonly string[];
   requestHeaders: readonly (readonly [string, string])[];
   received: readonly TrafficResponse[];
   unfinished: readonly UnfinishedResponse[];
   incompleteAcknowledgements?: readonly IncompleteAcknowledgement[];
   consoleErrorAcknowledgements?: readonly ConsoleErrorAcknowledgement[];
   consoleErrors: readonly string[];
}

export interface TrafficScanResult {
   apiCalls: string[];
   apiMentions: string[];
   tokenRequests: string[];
   credentialHeaders: string[];
   tokenResponses: string[];
   incompleteSecurityBodies: string[];
   acknowledgedSecurityBodies: string[];
   incompleteIncidental: string[];
   consoleErrors: string[];
   acknowledgedConsoleErrors: string[];
}

const sensitive = (kind: TrafficKind) => kind !== "other";
const incidental = (entry: { kind: TrafficKind; prefetch?: boolean }) => entry.kind === "other" || entry.prefetch === true;

/** Next marks router prefetch fetches with its own header; browser-level prefetch purpose headers are accepted too. */
export function isPrefetchHeaders(headers: Record<string, string>): boolean {
   const lower = Object.fromEntries(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value.toLowerCase()]));
   return lower["next-router-prefetch"] !== undefined || (lower["purpose"] ?? "").includes("prefetch") || (lower["sec-purpose"] ?? "").includes("prefetch");
}

/**
 * Classifies the automatic traffic invariant without letting an unread body disappear into the same bucket as an
 * incidental cancelled prefetch. HTML/RSC that the page actually needed is security evidence; unfinished static assets
 * and prefetch-only responses are accounted for separately because they are allowed to outlive the test.
 */
export function scanTraffic(input: TrafficScanInput): TrafficScanResult {
   const hasToken = (text: string | null | undefined) => input.previewTokens.some((token) => text?.includes(token));
   const incompleteSecurityBodies: string[] = [];
   const acknowledgedSecurityBodies: string[] = [];
   const incompleteIncidental: string[] = [];
   const classify = (entry: TrafficResponse | UnfinishedResponse, state: "unreadable" | "unfinished") => {
      const label = `${entry.url} (${state})`;
      if (sensitive(entry.kind) && !incidental(entry)) {
         const acknowledgement = input.incompleteAcknowledgements?.find((candidate) => candidate.matches(entry));
         if (acknowledgement) acknowledgedSecurityBodies.push(`${label}: ${acknowledgement.reason}`);
         else incompleteSecurityBodies.push(label);
      } else incompleteIncidental.push(label);
   };
   for (const response of input.received) if (response.text === null) classify(response, "unreadable");
   for (const response of input.unfinished) classify(response, "unfinished");

   return {
      apiCalls: input.requests.filter((url) => input.serverOnlyOrigins.some((origin) => url.startsWith(origin))),
      apiMentions: input.received.filter((response) => input.serverOnlyOrigins.some((origin) => response.text?.includes(origin))).map((response) => response.url),
      tokenRequests: input.requests.filter(hasToken),
      credentialHeaders: input.requestHeaders.filter(([name, value]) => name.toLowerCase() === "x-preview-token" || hasToken(value)).map(([name]) => name),
      tokenResponses: input.received.filter((response) => hasToken(response.text)).map((response) => response.url),
      incompleteSecurityBodies,
      acknowledgedSecurityBodies,
      incompleteIncidental,
      consoleErrors: input.consoleErrors.filter((error) => !input.consoleErrorAcknowledgements?.some((candidate) => candidate.matches(error))),
      acknowledgedConsoleErrors: input.consoleErrors.filter((error) => input.consoleErrorAcknowledgements?.some((candidate) => candidate.matches(error))),
   };
}
