import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VercelInsights } from "./VercelInsights";
import { stripAnalyticsQueryString } from "./VercelInsightsClient";

const mocks = vi.hoisted(() => ({
   analyticsProps: vi.fn(),
   speedInsightsProps: vi.fn(),
}));

vi.mock("@vercel/analytics/next", () => ({
   Analytics: (props: Record<string, unknown>) => {
      mocks.analyticsProps(props);
      return <i data-testid="analytics" />;
   },
}));
vi.mock("@vercel/speed-insights/next", () => ({
   SpeedInsights: (props: Record<string, unknown>) => {
      mocks.speedInsightsProps(props);
      return <i data-testid="speed-insights" />;
   },
}));

afterEach(() => {
   vi.unstubAllEnvs();
   vi.clearAllMocks();
});

type TestBeforeSend = (event: { type: string; url: string }) => { type: string; url: string } | null | undefined | false;

describe("VercelInsights", () => {
   it("renders nothing outside a Vercel build, so no host is asked for /_vercel scripts it does not serve", () => {
      vi.stubEnv("VERCEL", "");
      const { container } = render(<VercelInsights />);
      expect(container).toBeEmptyDOMElement();
   });

   it("renders Web Analytics and Speed Insights in a Vercel build", () => {
      vi.stubEnv("VERCEL", "1");
      const { getByTestId } = render(<VercelInsights />);
      expect(getByTestId("analytics")).toBeInTheDocument();
      expect(getByTestId("speed-insights")).toBeInTheDocument();
   });

   it("passes redaction middleware that removes checkout session query strings before either service sends", () => {
      vi.stubEnv("VERCEL", "1");
      render(<VercelInsights />);

      const analyticsBeforeSend = mocks.analyticsProps.mock.calls[0]?.[0]?.beforeSend as TestBeforeSend | undefined;
      const speedBeforeSend = mocks.speedInsightsProps.mock.calls[0]?.[0]?.beforeSend as TestBeforeSend | undefined;
      expect(analyticsBeforeSend).toBeTypeOf("function");
      expect(speedBeforeSend).toBeTypeOf("function");

      const analyticsEvent = analyticsBeforeSend?.({
         type: "pageview",
         url: "https://interviewnotes.test/pricing/return?session_id=cs_test_secret#completed",
      });
      const speedEvent = speedBeforeSend?.({
         type: "vital",
         url: "/pricing/return?session_id=cs_test_secret",
      });

      expect(analyticsEvent && analyticsEvent.url).toBe("https://interviewnotes.test/pricing/return#completed");
      expect(speedEvent && speedEvent.url).toBe("/pricing/return");
   });

   it("strips every query string while preserving the route and fragment", () => {
      expect(stripAnalyticsQueryString("https://interviewnotes.test/pricing?plan=annual#compare")).toBe(
         "https://interviewnotes.test/pricing#compare",
      );
      expect(stripAnalyticsQueryString("/pricing?plan=annual#compare")).toBe("/pricing#compare");
      expect(stripAnalyticsQueryString("/pricing#compare?anchor-only")).toBe("/pricing#compare?anchor-only");
      expect(stripAnalyticsQueryString("/pricing")).toBe("/pricing");
   });
});
