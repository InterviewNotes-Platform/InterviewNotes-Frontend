import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { PageContainer, ReadingColumn } from "@/components/layout/PageContainer";
import { Footer } from "@/components/layout/Footer";
import { BottomTabBar } from "@/components/layout/BottomTabBar";
import { NotFoundSearchButton, RequestedPath } from "@/components/not-found/NotFoundActions";
import { TRACKS_INDEX_HREF } from "@/lib/primary-navigation";

export const metadata: Metadata = {
   title: "Page not found | InterviewNotes",
   robots: { index: false, follow: false },
};

const DESTINATIONS = [
   { href: TRACKS_INDEX_HREF, name: "Tracks", description: "Learn a topic Lesson by Lesson, then practise on Problems" },
   { href: "/knowledge", name: "Knowledge", description: "Look up a single concept" },
   { href: "/", name: "Homepage", description: "See everything InterviewNotes covers" },
] as const;

// Next keeps sending the 404 status itself; this only changes what the visitor sees. Owner-approved
// design v1: the reading column, left-aligned, no card — search first, then the three destinations.
export default function NotFound() {
   return (
      <>
         <PageContainer as="main" className="py-16 md:py-24">
            <ReadingColumn>
               <p className="m-0 text-supporting font-semibold text-muted-foreground">Error 404</p>
               <h1 className="m-0 mt-2 text-section text-foreground text-balance">We couldn&rsquo;t find that page</h1>
               <p className="m-0 mt-3 max-w-prose text-body text-muted-foreground">The address may be mistyped, or the page may have moved.</p>
               <RequestedPath />
               <NotFoundSearchButton />
               <p className="m-0 mt-8 text-supporting font-semibold text-muted-foreground">Or go to</p>
               <ul className="m-0 mt-2 grid list-none gap-1 p-0">
                  {DESTINATIONS.map((destination) => (
                     <li key={destination.href}>
                        <Link
                           href={destination.href}
                           prefetch={false}
                           className="flex min-h-16 items-center justify-between gap-3 rounded-md px-3 py-2 text-body transition-colors hover:bg-surface"
                        >
                           <span>
                              <span className="block font-semibold text-foreground">{destination.name}</span>
                              <span className="block text-supporting text-muted-foreground">{destination.description}</span>
                           </span>
                           <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
                        </Link>
                     </li>
                  ))}
               </ul>
               <p className="m-0 mt-8 text-body text-muted-foreground">
                  Followed a link on InterviewNotes to get here?{" "}
                  <Link href="mailto:support@interviewnotes.io" className="inline-flex min-h-11 items-center font-medium text-foreground underline underline-offset-4">
                     Tell us at support@interviewnotes.io
                  </Link>
               </p>
            </ReadingColumn>
         </PageContainer>
         <Footer />
         <BottomTabBar />
      </>
   );
}
