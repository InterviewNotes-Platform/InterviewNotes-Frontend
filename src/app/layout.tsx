import type { Metadata } from "next";
import "./globals.css";
import { AppShell } from "@/components/layout/AppShell";
import { SmoothScroll } from "@/components/layout/SmoothScroll";
import { VercelInsights } from "@/components/layout/VercelInsights";
import { HOME_METADATA } from "./home-copy";
import { ThemeProvider } from "@/components/theme-provider";

export const metadata: Metadata = HOME_METADATA;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" data-scroll-behavior="smooth" suppressHydrationWarning>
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
        <SmoothScroll />
        <VercelInsights />
      </body>
    </html>
  );
}
