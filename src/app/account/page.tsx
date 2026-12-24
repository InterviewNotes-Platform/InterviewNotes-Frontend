import type { Metadata } from "next";
import { AccountPanel } from "@/components/account/AccountPanel";
import { BottomTabBar } from "@/components/layout/BottomTabBar";
import { Footer } from "@/components/layout/Footer";
import { PageContainer, ReadingColumn } from "@/components/layout/PageContainer";

/**
 * The account page (owner-chosen design "Account A", 24 Dec 2026): one list — plan, AI choices
 * and data in one place. noindex; signed-out visitors go to Log in with a return here. The
 * server render carries no account fact; the client asks the backend with the reader's token.
 */
export const metadata: Metadata = {
   title: "Your account | InterviewNotes",
   robots: { index: false, follow: false },
   referrer: "no-referrer",
};

export default function AccountPage() {
   return (
      <>
         <PageContainer as="main" className="py-12 md:py-16">
            <ReadingColumn>
               <p className="m-0 text-supporting font-medium uppercase tracking-wider text-muted-foreground">Account</p>
               <h1 className="m-0 mt-2 text-page text-foreground">Your account</h1>
               <p className="m-0 mt-3 text-lead text-foreground">Your plan, your AI choices and your data, in one place.</p>
               <div className="mt-8">
                  <AccountPanel apiUrl={process.env.NEXT_PUBLIC_API_URL || null} />
               </div>
            </ReadingColumn>
         </PageContainer>
         <Footer />
         <BottomTabBar current="account" />
      </>
   );
}
