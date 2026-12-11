import type { Metadata } from "next";
import "./globals.css";
import "katex/dist/katex.min.css";
import { AppShell } from "@/components/layout/AppShell";
import { SmoothScroll } from "@/components/layout/SmoothScroll";
import { VercelInsights } from "@/components/layout/VercelInsights";
import { ThemeProvider } from "@/components/theme-provider";

export const metadata: Metadata = {
  title: "InterviewNotes - Ace Your Tech Interviews",
  description: "The complete interview prep platform for SDE 3, Staff & Principal roles. Master System Design, ML System Design, LLD, and more.",
  keywords: ["System Design Interview", "ML System Design", "LLD", "Tech Interview Prep", "Staff Engineer"],
};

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
