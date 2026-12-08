"use client";

import type { ComponentProps } from "react";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";

type AnalyticsBeforeSend = NonNullable<ComponentProps<typeof Analytics>["beforeSend"]>;
type SpeedBeforeSend = NonNullable<ComponentProps<typeof SpeedInsights>["beforeSend"]>;

export function stripAnalyticsQueryString(url: string): string {
   try {
      const base = typeof window === "undefined" ? "http://localhost" : window.location.origin;
      const parsed = new URL(url, base);
      parsed.search = "";
      if (/^[a-zA-Z][a-zA-Z\d+.-]*:/.test(url) || url.startsWith("//")) return parsed.toString();
      return `${parsed.pathname}${parsed.hash}`;
   } catch {
      return url.split("?", 1)[0] ?? "";
   }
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
