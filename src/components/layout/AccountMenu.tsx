"use client";

import Link from "next/link";
import { useRef } from "react";
import { ChevronRight, Star } from "lucide-react";
import type { AuthDisplayUser } from "@/hooks/use-auth";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { TRACKS_ENTRY } from "@/lib/primary-navigation";
import { cn } from "@/lib/utils";

interface AccountMenuProps {
    user: AuthDisplayUser | null;
    loading: boolean;
    onSignOut: () => void;
    premium?: boolean;
}

// Derive initials from name or email
function initialsOf(user: AuthDisplayUser) {
    return (user.user_metadata?.full_name as string | undefined)
        ?.split(" ")
        .map((n: string) => n[0])
        .join("")
        .slice(0, 2)
        .toUpperCase() ?? user.email?.[0].toUpperCase() ?? "?";
}

/** The star seal of the premium member mark, drawn once here for the account menu, the mobile drawer, the phone
    tab bar and its sheet (owner decision 2026-12-27): no second copy anywhere. */
export function PremiumSeal() {
    return (
        <span className="absolute -right-1 -bottom-1 grid size-4 place-items-center rounded-full bg-premium ring-2 ring-background">
            <Star className="size-2.5 fill-background text-background" aria-hidden="true" />
        </span>
    );
}

/** The premium member mark: the premium-ink ring and star seal approved in option A. Existing tokens only. */
export function MemberAvatar({
    user,
    premium,
    "aria-hidden": ariaHidden,
}: {
    user: AuthDisplayUser;
    premium?: boolean;
    "aria-hidden"?: boolean | "true" | "false" | undefined;
}) {
    return (
        <span className="relative inline-flex" aria-hidden={ariaHidden}>
            <Avatar className={cn("size-8", premium ? "border-2 border-premium" : "border")}>
                <AvatarFallback className="bg-secondary text-supporting font-medium text-secondary-foreground">
                    {initialsOf(user)}
                </AvatarFallback>
            </Avatar>
            {premium ? <PremiumSeal /> : null}
        </span>
    );
}

/** The two-line premium billing row content shared by the account menu and the mobile drawer. */
export function PremiumBillingRow() {
    return (
        <>
            <Star className="size-3.5 shrink-0 fill-premium text-premium" aria-hidden="true" />
            <span className="flex min-w-0 flex-col">
                <span className="text-foreground">Premium membership</span>
                <span className="text-supporting text-muted-foreground">Manage billing</span>
            </span>
            <ChevronRight className="ml-auto shrink-0 text-muted-foreground" aria-hidden="true" />
        </>
    );
}

/** The slot has a fixed size, so resolving auth never moves the controls beside it. */
export function AccountMenu({ user, loading, onSignOut, premium }: AccountMenuProps) {
    // Pointer-driven closes must not return focus to the trigger: a mouse user who clicks an item or clicks
    // outside keeps no ring, while keyboard closes (Escape, Enter) still return focus and show it (approved
    // design-owner follow-up). Tracked by pointer down inside the content or outside it.
    const pointerClose = useRef(false);

    return (
        <div className="flex h-9 w-20 items-center justify-end">
            {loading ? null : user ? (
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button
                            variant="ghost"
                            size="icon"
                            className="rounded-full hover:bg-secondary focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                            aria-label={premium ? "Account menu, Premium member" : "Account menu"}
                        >
                            <MemberAvatar user={user} premium={premium} />
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                        className="w-56"
                        align="end"
                        onPointerDownOutside={() => {
                            pointerClose.current = true;
                        }}
                        onPointerDown={() => {
                            pointerClose.current = true;
                        }}
                        onKeyDown={() => {
                            // A keypress inside the open menu (Escape, arrows, typeahead) means the
                            // learner is on the keyboard now: the close is keyboard-driven even if the
                            // menu was opened or explored with a pointer first.
                            pointerClose.current = false;
                        }}
                        onCloseAutoFocus={(event) => {
                            if (pointerClose.current) event.preventDefault();
                            pointerClose.current = false;
                        }}
                    >
                        <DropdownMenuLabel className="truncate text-supporting font-normal text-muted-foreground">
                            {user.email}
                        </DropdownMenuLabel>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem asChild>
                            <Link href="/account">Account</Link>
                        </DropdownMenuItem>
                        {premium ? (
                            <>
                                <DropdownMenuItem asChild>
                                    <Link href="/account/billing" className="items-center gap-2.5">
                                        <PremiumBillingRow />
                                    </Link>
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                            </>
                        ) : null}
                        <DropdownMenuItem asChild>
                            <Link href={TRACKS_ENTRY}>Tracks</Link>
                        </DropdownMenuItem>
                        <DropdownMenuItem variant="destructive" onSelect={onSignOut}>
                            Log out
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            ) : (
                <Link
                    href="/login"
                    prefetch={false}
                    className="inline-flex h-8 items-center rounded-md bg-foreground px-3 text-sm font-medium text-background transition-micro hover:bg-foreground/90"
                >
                    Sign in
                </Link>
            )}
        </div>
    );
}
