"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { AuthDisplayUser } from "@/hooks/use-auth";
import { ChevronRight, Menu } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ModeToggle } from "@/components/ui/mode-toggle";
import {
    Sheet,
    SheetContent,
    SheetDescription,
    SheetHeader,
    SheetTitle,
    SheetTrigger,
} from "@/components/ui/sheet";
import { inertPage } from "@/lib/inertPage";
import { useTabBarSuppressed } from "@/lib/tabBarSuppression";
import { practiceEnabled } from "@/lib/practice-flag";
import { PREFETCH_PRIMARY, PREMIUM_HREF, primaryNav, type NavArea } from "@/lib/primary-navigation";
import type { PremiumEntitlement } from "@/components/layout/usePremiumEntitlement";
import { MemberAvatar } from "@/components/layout/AccountMenu";
import { cn } from "@/lib/utils";

interface MobileMenuProps {
    active: NavArea | null;
    user: AuthDisplayUser | null;
    loading: boolean;
    onSignOut: () => void;
    /** Header-owned entitlement state; absent in older call sites and tests, where the menu keeps the upsell row. */
    entitlement?: PremiumEntitlement;
}

// Radix skips links when choosing initial focus, which would land on the theme toggle at the bottom.
function focusFirstDestination(event: Event) {
    event.preventDefault();
    (event.target as HTMLElement).querySelector<HTMLElement>("nav a")?.focus();
}

const accountRow = "flex min-h-11 w-full items-center text-body text-foreground transition-micro hover:text-muted-foreground";

export function MobileMenu({ active, user, loading, onSignOut, entitlement }: MobileMenuProps) {
    const [open, setOpen] = useState(false);
    // Exactly one menu at a time (integrator review, point 6): below 768 px the tab bar carries the menu,
    // so this button hides — except where the bar itself is suppressed (Read mode, a full-screen drawing,
    // an attempt). There the header is the only menu and the button shows.
    const tabBarSuppressed = useTabBarSuppressed();
    const releasePage = useRef<() => void>(undefined);

    // Radix's `aria-hidden` spares a page with a live region, so the page is made inert before the sheet's layers mount.
    function changeOpen(next: boolean) {
        releasePage.current?.();
        releasePage.current = next ? inertPage() : undefined;
        setOpen(next);
    }
    const close = () => changeOpen(false);
    useEffect(() => () => releasePage.current?.(), []);

    return (
        <Sheet open={open} onOpenChange={changeOpen}>
            <SheetTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="Menu" className={`-mr-3 size-11 hover:bg-secondary ${tabBarSuppressed ? "" : "max-md:hidden "}lg:hidden`}>
                    <Menu className="size-6" />
                </Button>
            </SheetTrigger>
            <SheetContent
                data-mobile-menu
                className="gap-0 overflow-y-auto data-[state=closed]:duration-150 data-[state=open]:duration-200"
                onOpenAutoFocus={focusFirstDestination}
            >
                <SheetHeader className="h-16 justify-center border-b px-6 py-0">
                    <SheetTitle className="text-supporting font-medium text-muted-foreground">Menu</SheetTitle>
                    <SheetDescription className="sr-only">Primary navigation, account and theme</SheetDescription>
                </SheetHeader>
                <nav aria-label="Primary" className="px-6 py-4">
                    <ul>
                        {primaryNav().map(({ area, label, href }) => (
                            <li key={label}>
                                <Link
                                    href={href}
                                    prefetch={PREFETCH_PRIMARY}
                                    onClick={close}
                                    aria-current={area && area === active ? "page" : undefined}
                                    className={cn(
                                        "flex min-h-12 items-center border-l-2 border-transparent pl-4 text-subsection text-muted-foreground transition-micro hover:text-foreground",
                                        "aria-[current=page]:border-foreground aria-[current=page]:text-foreground"
                                    )}
                                >
                                    {label}
                                </Link>
                            </li>
                        ))}
                    </ul>
                </nav>
                <div className="mt-auto border-t px-6 py-3">
                    {entitlement === "premium" && user ? (
                        <Link href="/account/billing" onClick={close} className="mb-1 flex min-h-14 items-center gap-2.5">
                            <MemberAvatar user={user} premium aria-hidden="true" />
                            <span className="flex min-w-0 flex-col">
                                <span className="whitespace-nowrap text-body text-foreground">Premium membership</span>
                                <span className="text-supporting text-muted-foreground">Manage billing</span>
                            </span>
                            <ChevronRight className="ml-auto shrink-0 text-muted-foreground" aria-hidden="true" />
                        </Link>
                    ) : entitlement === "premium" ? null : (
                        <Link
                            href={PREMIUM_HREF}
                            onClick={close}
                            className="mb-1 flex min-h-11 items-center text-body font-semibold text-premium transition-micro hover:text-premium/80"
                        >
                            Premium
                        </Link>
                    )}
                    {loading ? null : user ? (
                        <>
                            <p className="truncate py-2 text-supporting text-muted-foreground">{user.email}</p>
                            {/* The primary navigation above already carries Tracks; this row is the practice history,
                                shown only while practice is available, per the design review of the menu. */}
                            {practiceEnabled() ? (
                                <Link href="/practice/history" onClick={close} className={accountRow}>Practice history</Link>
                            ) : null}
                            <Link href="/account" onClick={close} className={accountRow}>Account</Link>
                            <button
                                type="button"
                                onClick={() => { close(); onSignOut(); }}
                                className={cn(accountRow, "text-destructive hover:text-destructive/80")}
                            >
                                Log out
                            </button>
                        </>
                    ) : (
                        <Link href="/login" prefetch={false} onClick={close} className={accountRow}>Sign in</Link>
                    )}
                </div>
                <div className="flex items-center justify-between border-t px-6 py-3">
                    <span className="text-supporting text-muted-foreground">Theme</span>
                    <ModeToggle className="-mr-2 size-11" />
                </div>
            </SheetContent>
        </Sheet>
    );
}
