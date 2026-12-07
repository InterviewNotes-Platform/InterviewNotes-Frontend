"use client";

import Link from "next/link";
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

interface AccountMenuProps {
    user: AuthDisplayUser | null;
    loading: boolean;
    onSignOut: () => void;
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

/** The slot has a fixed size, so resolving auth never moves the controls beside it. */
export function AccountMenu({ user, loading, onSignOut }: AccountMenuProps) {
    return (
        <div className="flex h-9 w-20 items-center justify-end">
            {loading ? null : user ? (
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="rounded-full hover:bg-secondary" aria-label="Account menu">
                            <Avatar className="size-8 border">
                                <AvatarFallback className="bg-secondary text-supporting font-medium text-secondary-foreground">
                                    {initialsOf(user)}
                                </AvatarFallback>
                            </Avatar>
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent className="w-56" align="end">
                        <DropdownMenuLabel className="truncate text-supporting font-normal text-muted-foreground">
                            {user.email}
                        </DropdownMenuLabel>
                        <DropdownMenuSeparator />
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
                    className="inline-flex h-8 items-center rounded-md bg-foreground px-3 text-sm font-medium text-background transition-micro hover:bg-foreground/90"
                >
                    Sign in
                </Link>
            )}
        </div>
    );
}
