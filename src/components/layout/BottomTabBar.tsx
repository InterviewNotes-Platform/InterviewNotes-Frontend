"use client";

import { BookOpen, ChartNoAxesColumn, House, Target, UserRound } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { ModeToggle } from "@/components/ui/mode-toggle";
import { useAuth } from "@/hooks/use-auth";
import { useSignOut } from "@/hooks/use-sign-out";
import { usePremiumEntitlement } from "@/components/layout/usePremiumEntitlement";
import { MemberAvatar, PremiumBillingRow, PremiumSeal } from "@/components/layout/AccountMenu";
import type { AuthDisplayUser } from "@/hooks/use-auth";
import { inertPage } from "@/lib/inertPage";
import { practiceEnabled } from "@/lib/practice-flag";
import { activeArea, LEARN_HREF, PRACTICE_HREF, PREMIUM_HREF, PROGRESS_HREF } from "@/lib/primary-navigation";
import { useTabBarSuppressed } from "@/lib/tabBarSuppression";

const TAB =
   "flex h-16 flex-1 cursor-pointer flex-col items-center justify-center gap-1 text-xs font-medium text-muted-foreground transition-micro hover:text-foreground aria-[current=page]:font-bold aria-[current=page]:text-foreground";
const ROW = "flex min-h-12 w-full cursor-pointer items-center px-6 text-left text-body text-foreground hover:bg-muted";

/** Everything the sheet shares with a hook into the page: closing releases the inertness taken before the sheet's layers mounted. */
function useSheetPage() {
   const [open, setOpen] = useState(false);
   const release = useRef<() => void>(undefined);
   function change(next: boolean) {
      release.current?.();
      release.current = next ? inertPage() : undefined;
      setOpen(next);
   }
   useEffect(() => () => release.current?.(), []);
   return { open, change, close: () => change(false) };
}

function ThemeRow() {
   return (
      <div className="flex min-h-12 items-center justify-between px-6">
         <span className="text-body text-foreground">Theme</span>
         <ModeToggle className="-mr-2 size-11" />
      </div>
   );
}

/** The Account tab icon with the premium member mark (owner decision 2026-12-27): the 2 px premium-ink ring and
    the one star seal drawing shared from AccountMenu. The transparent border box is always present, so the ring
    appearing never shifts anything; the seal is absolutely positioned and takes no space at all. */
function AccountTabIcon({ premium }: { premium: boolean }) {
   // The ring is an outline, never a border: it takes no space, so the icon keeps exactly the other four
   // tabs’ size and the label sits on the same baseline for members and everybody else (design review, look 7).
   return (
      <span className="relative inline-flex">
         <UserRound aria-hidden="true" className={premium ? "size-5 rounded-full outline-2 outline-offset-2 outline-premium" : "size-5"} />
         {premium ? <PremiumSeal /> : null}
      </span>
   );
}

/** The Account sheet, signed in (owner decision 2026-12-27): everything only the menu holds — Account, Billing,
    the membership row, Practice history while practice is available, Help, light and dark, Log out. For a Premium
    member (owner decision, same day): the MemberAvatar with ring and star in the header, the shared
    PremiumBillingRow as the first row with a divider below — the one way to billing, the separate Billing row
    gone — then Account, Practice history, Help, Theme, Log out. Free, loading and signed-out sheets do not
    change. */
function SignedInSheet({ user, entitlement, current }: { user: AuthDisplayUser; entitlement: "free" | "premium" | "loading" | "signedOut"; current?: boolean }) {
   const signOut = useSignOut();
   const { open, change, close } = useSheetPage();
   const premium = entitlement === "premium";
   const email = user.email;
   return (
      <Sheet open={open} onOpenChange={change}>
         <SheetTrigger asChild>
            <button type="button" className={TAB} aria-current={current ? "page" : undefined} aria-label={premium ? "Account, Premium member" : undefined}>
               <AccountTabIcon premium={premium} />
               Account
            </button>
         </SheetTrigger>
         <SheetContent side="bottom" className="max-h-[85dvh] gap-0 overflow-y-auto pb-[env(safe-area-inset-bottom)] motion-reduce:animate-none">
            <SheetHeader className="border-b px-6 py-4 pr-16">
               {premium ? (
                  // Two lines beside the avatar for a member (design review, look 8): Account over the email.
                  <div className="flex items-center gap-3">
                     <MemberAvatar user={user} premium aria-hidden="true" />
                     <span className="flex min-w-0 flex-col">
                        <SheetTitle className="text-body">Account</SheetTitle>
                        <SheetDescription className="truncate">{email}</SheetDescription>
                     </span>
                  </div>
               ) : (
                  <>
                     <SheetTitle className="text-body">Account</SheetTitle>
                     <SheetDescription className="truncate">{email}</SheetDescription>
                  </>
               )}
            </SheetHeader>
            <div className="py-2">
               {premium ? (
                  <>
                     <Link href="/account/billing" prefetch={false} onClick={close} className={`${ROW} gap-2.5`}>
                        <PremiumBillingRow />
                     </Link>
                     <div className="my-2 border-t border-border" role="separator" />
                  </>
               ) : null}
               <Link href="/account" prefetch={false} onClick={close} className={ROW}>
                  Account
               </Link>
               {premium ? null : (
                  <>
                     <Link href="/account/billing" prefetch={false} onClick={close} className={ROW}>
                        Billing
                     </Link>
                     {/* Neither row while the membership is still loading (integrator review, point 9):
                         a member must never briefly see the Premium offer. */}
                     {entitlement === "loading" ? null : (
                        <Link href={PREMIUM_HREF} prefetch={false} onClick={close} className={`${ROW} font-semibold text-premium`}>
                           Premium
                        </Link>
                     )}
                  </>
               )}
               {practiceEnabled() ? (
                  <Link href="/practice/history" prefetch={false} onClick={close} className={ROW}>
                     Practice history
                  </Link>
               ) : null}
               <Link href="/help" prefetch={false} onClick={close} className={ROW}>
                  Help
               </Link>
               <ThemeRow />
               <button
                  type="button"
                  onClick={() => {
                     close();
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

/** The Account sheet, signed out: the tab opens the sheet rather than /login — Sign in with the return path,
    Premium, Help, light and dark. */
function SignedOutSheet({ path, current }: { path: string; current?: boolean }) {
   const { open, change, close } = useSheetPage();
   // Read inside the sheet's render: the content mounts only once opened, so this is the live query at open
   // time — a filter that changed the URL without navigating (Knowledge topics) is never lost to a stale capture.
   const search = typeof window === "undefined" ? "" : window.location.search;
   const returnPath = path === "/login" || path === "/signup" ? "/" : path + search;
   return (
      <Sheet open={open} onOpenChange={change}>
         <SheetTrigger asChild>
            <button type="button" className={TAB} aria-current={current ? "page" : undefined}>
               <UserRound aria-hidden="true" className="size-5" />
               Account
            </button>
         </SheetTrigger>
         <SheetContent side="bottom" className="max-h-[85dvh] gap-0 overflow-y-auto pb-[env(safe-area-inset-bottom)] motion-reduce:animate-none">
            <SheetHeader className="border-b px-6 py-4 pr-16">
               <SheetTitle className="text-body">Account</SheetTitle>
               <SheetDescription className="sr-only">Sign in, Premium, Help and theme</SheetDescription>
            </SheetHeader>
            <div className="py-2">
               <Link href={`/login?redirect=${encodeURIComponent(returnPath)}`} prefetch={false} onClick={close} className={ROW}>
                  Sign in
               </Link>
               <Link href={PREMIUM_HREF} prefetch={false} onClick={close} className={`${ROW} font-semibold text-premium`}>
                  Premium
               </Link>
               <Link href="/help" prefetch={false} onClick={close} className={ROW}>
                  Help
               </Link>
               <ThemeRow />
            </div>
         </SheetContent>
      </Sheet>
   );
}

/** The phone's one bar (owner decision 2026-12-27): below 768 px on every page, placed once here in the shell —
    the exceptions (Read mode, a full-screen diagram, the practice workspace during an attempt) register with the
    suppression registry rather than opting out page by page. Home, Learn, Practice, Progress and Account, with the
    same area marks as the header, derived from the pathname. The in-flow spacer keeps every page's bottom clear of
    the fixed bar plus the safe area. */
export function BottomTabBar() {
   const { user, loading } = useAuth();
   const entitlement = usePremiumEntitlement();
   const pathname = usePathname();
   const suppressed = useTabBarSuppressed();
   const active = activeArea(pathname);
   const path = (pathname ?? "").split(/[?#]/, 1)[0];
   const accountCurrent = path.startsWith("/account");
   /* The return path keeps the query where the destination is a list the filters live on (integrator review,
      point 8), and the sign-in pages themselves never send one — signing in from /login must not return to it.
      Read at click time from the window because useSearchParams would suspend the whole shell. */
   // The path comes from the router (consistent server and client); the query is read where the sheet
   // opens, so a filtered list keeps its filters.
   const current = (area: string) => (active === area ? "page" : undefined);
   if (suppressed) return null;
   return (
      <>
         <div aria-hidden="true" className="h-[calc(4rem+env(safe-area-inset-bottom))] md:hidden" data-bottom-tabs-spacer="" />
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
               <SignedInSheet user={user} entitlement={entitlement} current={accountCurrent} />
            ) : loading ? (
               <span aria-hidden="true" className={TAB} />
            ) : (
               <SignedOutSheet path={path} current={accountCurrent} />
            )}
         </nav>
      </>
   );
}
