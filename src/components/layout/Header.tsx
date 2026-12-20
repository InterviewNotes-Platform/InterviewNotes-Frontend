"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Button } from "@/components/ui/button";
import { BrandMark } from "@/components/layout/BrandMark";
import { AccountMenu } from "@/components/layout/AccountMenu";
import { MobileMenu } from "@/components/layout/MobileMenu";
import { LinkPending } from "@/components/navigation/LinkPending";
import { PageContainer } from "@/components/layout/PageContainer";
import { SearchEntry } from "@/components/search/SearchEntry";
import { ModeToggle } from "@/components/ui/mode-toggle";
import { useAuth } from "@/hooks/use-auth";
import { usePremiumEntitlement } from "@/components/layout/usePremiumEntitlement";
import { useSignOut } from "@/hooks/use-sign-out";
import { activeArea, PREFETCH_PRIMARY, PREMIUM_HREF, primaryNav } from "@/lib/primary-navigation";

// Legacy pages size themselves against this header (calc(100vh - 4rem), sticky top-16): keep h-16 + 1px border.
export function Header() {
    const { user, loading } = useAuth();
    const active = activeArea(usePathname());
    const handleSignOut = useSignOut();
    const entitlement = usePremiumEntitlement();

    return (
        <header data-site-header className="sticky top-0 z-50 w-full border-b border-border bg-background">
            <PageContainer className="flex h-16 items-center justify-between gap-6">
                <div className="flex min-w-0 items-center gap-6">
                    <Link href="/" prefetch={false} className="relative shrink-0 whitespace-nowrap text-lg font-bold after:absolute after:inset-x-0 after:-inset-y-2">
                        <BrandMark />
                    </Link>
                    <nav aria-label="Primary" className="hidden lg:block">
                        <ul className="flex items-center">
                            {primaryNav().map(({ area, label, href }) => (
                                <li key={label}>
                                    <Button
                                        asChild
                                        variant="ghost"
                                        className="h-9 text-sm font-medium text-foreground/70 hover:bg-muted/50 hover:text-foreground aria-[current=page]:bg-muted/50 aria-[current=page]:text-foreground"
                                    >
                                        <Link href={href} prefetch={PREFETCH_PRIMARY} aria-current={area && area === active ? "page" : undefined} className="relative">
                                            {label}
                                            <LinkPending />
                                        </Link>
                                    </Button>
                                </li>
                            ))}
                        </ul>
                    </nav>
                </div>
                <div className="ml-auto flex shrink-0 items-center gap-4 lg:gap-2">
                    <SearchEntry />
                    <div className="hidden shrink-0 items-center gap-2 lg:flex">
                        {entitlement === "premium" ? (
                            <Button asChild className="h-8 bg-gold text-sm font-semibold text-gold-foreground hover:bg-gold-hover hover:text-gold-foreground">
                                <Link href="/account/billing" prefetch={false} aria-label="Premium active — manage your billing">Premium</Link>
                            </Button>
                        ) : entitlement === "loading" ? null : (
                            <Button asChild variant="outline" className="h-8 border-gold/50 text-sm font-semibold text-premium hover:bg-gold/10 hover:text-premium">
                                <Link href={PREMIUM_HREF} prefetch={false}>Premium</Link>
                            </Button>
                        )}
                        <ModeToggle />
                        <AccountMenu user={user} loading={loading} onSignOut={handleSignOut} />
                    </div>
                    <MobileMenu active={active} user={user} loading={loading} onSignOut={handleSignOut} entitlement={entitlement} />
                </div>
            </PageContainer>
        </header>
    );
}
