import Link from "next/link";
import { ChevronLeft } from "lucide-react";

/**
 * The back link every page below an area page carries (owner-approved Design A, 2026-12-27): 44 px on phones,
 * quiet on larger windows where the sidebar and breadcrumbs already orient.
 */
export function BackLink({ href, label }: { href: string; label: string }) {
   return (
      <nav aria-label="Back" className="mb-1 md:mb-4">
         <Link href={href} prefetch={false} className="inline-flex min-h-11 items-center gap-1 text-body text-[var(--primary-text)] underline-offset-4 hover:underline md:min-h-0">
            <ChevronLeft aria-hidden="true" className="size-4" />
            {label}
         </Link>
      </nav>
   );
}
