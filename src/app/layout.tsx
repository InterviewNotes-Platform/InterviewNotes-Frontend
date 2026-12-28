import type { Metadata } from "next";
import "./globals.css";
import { AppShell } from "@/components/layout/AppShell";
import { VercelInsights } from "@/components/layout/VercelInsights";
import { HISTORY_PATCH } from "@/lib/history-patch";
import { DEPTH_PREPAIN_SCRIPT } from "@/lib/reader/depth";
import { PRACTICED_PREPAIN_SCRIPT } from "@/lib/practice/practiced";
import { INTERVIEW_PREPAIN_SCRIPT } from "@/lib/preparation/interviewFlag";
import { FLOW_PREHIDE_SCRIPT, READER_SIDEBAR_SCRIPT } from "@/lib/reader/readerPrefs";
import { withPreviewRobots } from "./_catalog/PreviewMarker";
import { HOME_METADATA } from "./home-copy";
import { ThemeProvider } from "@/components/theme-provider";

// Preview-guarded like every public page: a preview deployment publishes no production URL, even by inheritance.
export const metadata: Metadata = withPreviewRobots(HOME_METADATA);

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className="font-sans antialiased min-h-screen bg-background"
      >
        {/* The framework's hydration history write replaces the address with the canonical path captured before
            hydration, stripping a fragment written in the hydration window — and replaceState fires no hashchange,
            so nothing can recover after the fact. This pre-hydration patch reattaches a live fragment to a same-path
            write instead: the strip never happens. Navigations go through pushState, which keeps its native behavior: a visitor following a link to a fragment-free address keeps none. */}
        <script
          dangerouslySetInnerHTML={{
            __html: HISTORY_PATCH,
          }}
        />
        {/* The stored Track-sidebar fold, before the first paint (N2): statically rendered reader pages cannot
            read the cookie on the server, so the stylesheet mirrors this record until the shell adopts it. */}
        <script
          dangerouslySetInnerHTML={{
            __html: READER_SIDEBAR_SCRIPT,
          }}
        />
        {/* The practice-card pre-paint hide, before the first paint: only a hash arrival, a reload or a
            back/forward restoration can open at a broad diagram — plain loads open at the page top. */}
        <script
          dangerouslySetInnerHTML={{
            __html: FLOW_PREHIDE_SCRIPT,
          }}
        />
        {/* The stored reading depth (RD-1 §1), before the first paint: only when the record exists does the
            stylesheet hide the deeper bands — without JavaScript, in print and for search engines everything
            renders. */}
        <script
          dangerouslySetInnerHTML={{
            __html: DEPTH_PREPAIN_SCRIPT,
          }}
        />
        {/* The practiced record, before the first paint: only when the flag exists does the stylesheet hide
            Practice's first-visit intro — without JavaScript every visit renders the whole page. */}
        <script
          dangerouslySetInnerHTML={{
            __html: PRACTICED_PREPAIN_SCRIPT,
          }}
        />
        {/* The interview line's slot, before the first paint: the device flag's one or two lines reserve the
            space, so the card below never moves after the first arrival (MO-1 v1.1 F4). */}
        <script
          dangerouslySetInnerHTML={{
            __html: INTERVIEW_PREPAIN_SCRIPT,
          }}
        />
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          <AppShell>{children}</AppShell>
        </ThemeProvider>
        <VercelInsights />
      </body>
    </html>
  );
}
