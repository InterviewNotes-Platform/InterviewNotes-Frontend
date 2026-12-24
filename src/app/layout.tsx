import type { Metadata } from "next";
import "./globals.css";
import { AppShell } from "@/components/layout/AppShell";
import { VercelInsights } from "@/components/layout/VercelInsights";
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
            write instead: the strip never happens. Writes to another path (real navigations) pass through untouched. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){for(const f of["replaceState","pushState"]){const original=history[f].bind(history);history[f]=function(state,unused,url){if(url!=null&&location.hash!==""){try{const next=new URL(url,location.href);if(next.hash===""&&next.pathname===location.pathname&&next.search===location.search){next.hash=location.hash;url=next.pathname+next.search+next.hash;}}catch(e){}}return original(state,unused,url);};}})();`,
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
