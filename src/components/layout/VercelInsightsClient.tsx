"use client";

import type { ComponentProps } from "react";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";

type AnalyticsBeforeSend = NonNullable<ComponentProps<typeof Analytics>["beforeSend"]>;
type SpeedBeforeSend = NonNullable<ComponentProps<typeof SpeedInsights>["beforeSend"]>;

export function stripAnalyticsQueryString(url: string): string {
   const queryIndex = url.indexOf("?");
   const hashIndex = url.indexOf("#");
   if (queryIndex === -1 || (hashIndex !== -1 && hashIndex < queryIndex)) return url;
   return url.slice(0, queryIndex) + (hashIndex === -1 ? "" : url.slice(hashIndex));
}

const redactAnalyticsEvent: AnalyticsBeforeSend = (event) => ({
   ...event,
   url: stripAnalyticsQueryString(event.url),
});

const redactSpeedEvent: SpeedBeforeSend = (event) => ({
   ...event,
   url: stripAnalyticsQueryString(event.url),
});

export function VercelInsightsClient() {
   return (
      <>
         <Analytics beforeSend={redactAnalyticsEvent} />
         <SpeedInsights beforeSend={redactSpeedEvent} />
      </>
   );
}
