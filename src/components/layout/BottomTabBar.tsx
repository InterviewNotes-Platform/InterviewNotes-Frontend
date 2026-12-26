"use client";

import { BookOpen, ChartNoAxesColumn, House, Target, UserRound } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useAuth } from "@/hooks/use-auth";
import { useSignOut } from "@/hooks/use-sign-out";
import { inertPage } from "@/lib/inertPage";
import { activeArea, LEARN_HREF, PRACTICE_HREF, PROGRESS_HREF } from "@/lib/primary-navigation";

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

/** The phone's one menu (spec §5.6, design check 2026-12-27): Home, Learn, Practice, Progress and Account,
    with the same links and area marks as the header's menu — so it derives them from the pathname instead
    of a per-page prop. Search stays in the phone header. Rendered on the same pages as before. */
export function BottomTabBar() {
   const { user, loading } = useAuth();
   const pathname = usePathname();
   const active = activeArea(pathname);
   const accountCurrent = (pathname ?? "").split(/[?#]/, 1)[0].startsWith("/account");
   const current = (area: string) => (active === area ? "page" : undefined);
   return (
      <nav aria-label="Sections" data-bottom-tabs="" className="fixed inset-x-0 bottom-0 z-40 flex border-t border-border bg-background pb-[env(safe-area-inset-bottom)] md:hidden">
         <Link href="/" prefetch={false} aria-current={current("home")} className={TAB}>
            <House aria-hidden="true" className="size-5" />
            Home
         </Link>
         <Link href={LEARN_HREF} prefetch={false} aria-current={current("learn")} className={TAB}>
            <BookOpen aria-hidden="true" className="size-5" />
            Learn
         </Link>
         <Link href={PRACTICE_HREF} prefetch={false} aria-current={current("practice")} className={TAB}>
            <Target aria-hidden="true" className="size-5" />
            Practice
         </Link>
         <Link href={PROGRESS_HREF} prefetch={false} aria-current={current("progress")} className={TAB}>
            <ChartNoAxesColumn aria-hidden="true" className="size-5" />
            Progress
         </Link>
         {user ? (
            <AccountSheet email={user.email} current={accountCurrent} />
         ) : loading ? (
            <span aria-hidden="true" className={TAB} />
         ) : (
            <Link href="/login" prefetch={false} className={TAB} aria-current={accountCurrent ? "page" : undefined}>
               <UserRound aria-hidden="true" className="size-5" />
               Account
            </Link>
         )}
      </nav>
   );
}
