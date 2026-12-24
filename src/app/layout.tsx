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
