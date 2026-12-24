"use client";

import { BookOpen, Search, UserRound } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { openSearch } from "@/components/search/openSearch";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useAuth } from "@/hooks/use-auth";
import { useSignOut } from "@/hooks/use-sign-out";
import { inertPage } from "@/lib/inertPage";
import { TRACKS_INDEX_HREF } from "@/lib/primary-navigation";

const TAB =
   "flex h-16 flex-1 cursor-pointer flex-col items-center justify-center gap-1 text-xs font-medium text-muted-foreground transition-micro hover:text-foreground aria-[current=page]:font-bold aria-[current=page]:text-foreground";
const ROW = "flex min-h-12 w-full cursor-pointer items-center px-6 text-left text-body text-foreground hover:bg-muted";

/** The signed-in Account tab: the header's account destinations, in a sheet from the bottom. */
function AccountSheet({ email, current }: { email: string | undefined; current?: boolean }) {
   const signOut = useSignOut();
   const [open, setOpen] = useState(false);
   const release = useRef<() => void>(undefined);
   // Taken before the sheet's own layers are in the document, and released if a navigation unmounts it while open.
   function change(next: boolean) {
      release.current?.();
      release.current = next ? inertPage() : undefined;
      setOpen(next);
   }
   useEffect(() => () => release.current?.(), []);
   return (
      <Sheet open={open} onOpenChange={change}>
         <SheetTrigger asChild>
            <button type="button" className={TAB} aria-current={current ? "page" : undefined}>
               <UserRound aria-hidden="true" className="size-5" />
               Account
            </button>
         </SheetTrigger>
         <SheetContent side="bottom" className="gap-0 pb-[env(safe-area-inset-bottom)] motion-reduce:animate-none">
            <SheetHeader className="border-b px-6 py-4 pr-16">
               <SheetTitle className="text-body">Account</SheetTitle>
               <SheetDescription className="truncate">{email}</SheetDescription>
            </SheetHeader>
            <div className="py-2">
               <Link href={TRACKS_INDEX_HREF} prefetch={false} onClick={() => change(false)} className={ROW}>
                  Tracks
               </Link>
               <Link href="/account" prefetch={false} onClick={() => change(false)} className={ROW}>
                  Account
               </Link>
               <Link href="/account/billing" prefetch={false} onClick={() => change(false)} className={ROW}>
                  Billing
               </Link>
               <button
                  type="button"
                  onClick={() => {
                     change(false);
                     void signOut();
                  }}
                  className={`${ROW} text-destructive`}
               >
                  Log out
               </button>
            </div>
         </SheetContent>
      </Sheet>
   );
}

/** The phone's section bar on the Track pages only (FE-3 §8.4). The header and its menu stay as they are.
    Pages outside the Tracks section pass current={null}: no tab is current where nothing is being browsed. */
export function BottomTabBar({ current = "tracks" }: { current?: "tracks" | "account" | null }) {
   const { user, loading } = useAuth();
   return (
      <nav aria-label="Sections" data-bottom-tabs="" className="fixed inset-x-0 bottom-0 z-40 flex border-t border-border bg-background pb-[env(safe-area-inset-bottom)] md:hidden">
         <Link href={TRACKS_INDEX_HREF} prefetch={false} aria-current={current === "tracks" ? "page" : undefined} className={TAB}>
            <BookOpen aria-hidden="true" className="size-5" />
            Tracks
         </Link>
         <button type="button" onClick={openSearch} className={TAB}>
            <Search aria-hidden="true" className="size-5" />
            Search
         </button>
         {user ? (
            <AccountSheet email={user.email} current={current === "account"} />
         ) : loading ? (
            <span aria-hidden="true" className={TAB} />
         ) : (
            <Link href="/login" prefetch={false} className={TAB} aria-current={current === "account" ? "page" : undefined}>
               <UserRound aria-hidden="true" className="size-5" />
               Account
            </Link>
         )}
      </nav>
   );
}
