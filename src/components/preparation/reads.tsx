"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PreparationReadError } from "@/lib/preparation/real-client";
import { createClient } from "@/lib/supabase/client";
import type { PreparationRepository } from "@/lib/preparation/repository";

/**
 * The one read pattern every preparation surface shares. Each section reads independently (integrator
 * review 8104847773 point 4): one failed read never takes the rest of the page down — the section that
 * failed says so with its own Try again, and the sections that loaded stay. A read that fails because
 * there is no session (no token, or the server answered 401) is not a failure the Try again button can
 * fix: the state is `unauthenticated` and the surface shows its sign-in state instead.
 *
 * The state settles only asynchronously: nothing is written synchronously in the effect body, so a fresh
 * attempt reads as "loading" simply because nothing has settled for it yet. A caller that is holding write
 * state open may opt into the last ready answer during the re-read; failure and unauthenticated still replace it.
 */
export type ReadState<T> = { kind: "loading" } | { kind: "failed"; featureOff?: boolean } | { kind: "unauthenticated" } | { kind: "ready"; value: T };

function preparationFeatureOff(error: unknown): boolean {
   return error instanceof PreparationReadError && (error.code === "preparation_feature_disabled" || error.code === "skill_evidence_disabled");
}

type Settled<T> = { attempt: number; state: Exclude<ReadState<T>, { kind: "loading" }> };

export function usePreparationRead<T>(repository: PreparationRepository | null, read: (repository: PreparationRepository) => Promise<T>, attempt: number, retainReadyWhileLoading = false): ReadState<T> {
   const [settled, setSettled] = useState<Settled<T> | null>(null);
   useEffect(() => {
      if (!repository) return;
      let current = true;
      read(repository).then(
         (value) => current && setSettled({ attempt, state: { kind: "ready", value } }),
         (error) => current && setSettled({ attempt, state: error instanceof PreparationReadError && error.unauthenticated ? { kind: "unauthenticated" } : { kind: "failed", featureOff: error instanceof PreparationReadError && preparationFeatureOff(error) } })
      );
      return () => {
         current = false;
      };
      // The read closure captures everything it needs; the attempt counter is the retry signal. The
      // closure's identity changes every render, which is deliberate cover: the attempt key is what
      // decides whether a settlement still counts as current.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [repository, attempt]);
   if (!repository || !settled || settled.attempt !== attempt) {
      if (retainReadyWhileLoading && settled?.state.kind === "ready") return settled.state;
      return { kind: "loading" };
   }
   return settled.state;
}


export type Signin = "checking" | "signed-in" | "signed-out" | "check-failed";

/**
 * The one sign-in check every preparation surface shares: the same getSession chain as the rest of the
 * app — a construction that throws in an unconfigured build and a network-failed refresh both read as
 * "check-failed", an ended session as cleanly signed out.
 */
/**
 * The signed-in owner's id, for keying device-local state (drafts) to the account that wrote it:
 * null until the session resolves and whenever it has not. Same getSession chain as useSignin.
 */
export function useOwnerId(): string | null {
   const [owner, setOwner] = useState<string | null>(null);
   useEffect(() => {
      let live = true;
      let unsubscribe: (() => void) | undefined;
      Promise.resolve()
         .then(() => createClient().auth.getSession())
         .then(({ data }) => {
            if (live) setOwner(data.session?.user?.id ?? null);
         })
         .catch(() => {});
      // An account switch in any tab replaces the owner: device-local drafts keyed to the old
      // account must stop being read or written the moment the session changes.
      Promise.resolve()
         .then(() =>
            createClient().auth.onAuthStateChange((_event, session) => {
               if (live) setOwner(session?.user?.id ?? null);
            })
         )
         .then((result) => {
            if (!result) return;
            const subscription = result.data.subscription;
            if (!live) {
               subscription.unsubscribe();
               return;
            }
            unsubscribe = () => subscription.unsubscribe();
         })
         .catch(() => {});
      return () => {
         live = false;
         unsubscribe?.();
      };
   }, []);
   return owner;
}

export function useSignin(): Signin {
   return useSigninIdentity().signin;
}

/**
 * The sign-in check with the session's user identity attached. Surfaces holding a learner's private rows key
 * on the identity: an account switch in another tab is a SIGNED_IN event with no signed-out in between, and
 * without the identity nothing would ever change — the previous account's rows would stay on screen.
 */
export function useSigninIdentity(): { signin: Signin; userId: string | null } {
   const [state, setState] = useState<{ signin: Signin; userId: string | null }>({ signin: "checking", userId: null });
   useEffect(() => {
      let live = true;
      let unsubscribe: (() => void) | undefined;
      Promise.resolve()
         .then(() => createClient().auth.getSession())
         .then(({ data, error }) => {
            if (!live) return;
            if (data.session) setState({ signin: "signed-in", userId: data.session.user?.id ?? null });
            else if (error) setState({ signin: "check-failed", userId: null });
            else setState({ signin: "signed-out", userId: null });
         })
         .catch(() => {
            if (live) setState({ signin: "check-failed", userId: null });
         });
      // A learner's private rows must not survive sign-out (Devin Review SEC finding): follow the same
      // auth changes the header follows. In an unconfigured build the construction throws and the chain
      // quietly does nothing — the getSession chain above already reads as check-failed there.
      Promise.resolve()
         .then(() =>
            createClient().auth.onAuthStateChange((event, session) => {
               if (!live) return;
               if (event === "SIGNED_OUT") setState({ signin: "signed-out", userId: null });
               else if (event === "SIGNED_IN") setState({ signin: "signed-in", userId: session?.user?.id ?? null });
            })
         )
         .then((result) => {
            if (!result) return;
            const subscription = result.data.subscription;
            if (!live) {
               subscription.unsubscribe();
               return;
            }
            unsubscribe = () => subscription.unsubscribe();
         })
         .catch(() => {});
      return () => {
         live = false;
         unsubscribe?.();
      };
   }, []);
   return state;
}

/**
 * The signed-out state every preparation surface shares (integrator review 8104847773 point 3): without a
 * session "try again" cannot help, so the surface says what it holds and offers sign-in with a redirect back
 * to exactly this path — the same shape `/prepare` and `/progress` already use.
 */
export function SignInState({ path, holds }: { path: string; holds: string }) {
   return (
      <div className="mt-6">
         <p className="text-base leading-relaxed text-muted-foreground">{holds}</p>
         <p className="mt-4 text-base leading-relaxed text-muted-foreground">Sign in to see yours.</p>
         <Link
            href={`/login?redirect=${encodeURIComponent(path)}`}
            className="mt-5 inline-flex min-h-11 items-center rounded-lg bg-[var(--gold)] px-5 py-2 text-sm font-semibold text-[var(--gold-foreground)] transition-opacity hover:opacity-90"
         >
            Sign in
         </Link>
      </div>
   );
}

/** One section's own failure state: the rest of the page is untouched, and the retry re-reads this section only. */
export function SectionFailed({ label, onRetry }: { label: string; onRetry: () => void }) {
   return (
      <div role="status" className="mt-4 rounded-2xl border border-border/60 bg-background p-5">
         <p className="m-0 text-body text-muted-foreground">{label} could not be read right now.</p>
         <button
            type="button"
            onClick={onRetry}
            className="mt-3 inline-flex min-h-11 cursor-pointer items-center rounded-full border border-border px-5 text-[15px] font-medium text-foreground transition-micro hover:bg-muted"
         >
            Try again
         </button>
      </div>
   );
}

// ---------------------------------------------------------------------------
// Paginated lists

/**
 * The one paginated-list pattern (integrator review 8104847773 point 5): the backend answers 25 rows by
 * default, so where `total` is larger than what is shown the screen says "Showing 25 of N" and offers
 * "Show more" — each click reads the next page at the offset of what is already shown and appends. A retry
 * re-reads from the first page; a failed "Show more" leaves what is already shown in place and can be
 * tried again for the same page. Like every read here, a missing session is the unauthenticated state,
 * never a failure to retry.
 */
export type PagedState<T, TList = unknown> =
   | { kind: "loading" }
   | { kind: "failed"; featureOff?: boolean; status?: number | null; code?: string | null }
   | { kind: "unauthenticated" }
   /** `firstPage` keeps the whole first response: list reads can carry siblings of the rows (the mock list's
       per-category options) that the appending pages never need to re-read. */
   | { kind: "ready"; items: T[]; total: number; more: "idle" | "loading" | "failed"; firstPage: TList };

type PagedSettled<TItem, TList> = { attempt: number; state: Exclude<PagedState<TItem, TList>, { kind: "loading" }> };

type ItemOf<TList> = TList extends { items: (infer TItem)[] } ? TItem : never;

export function usePaginatedRead<TList extends { items: unknown[]; total: number }>(
   repository: PreparationRepository | null,
   readPage: (repository: PreparationRepository, offset: number) => Promise<TList>,
   attempt: number
): [PagedState<ItemOf<TList>, TList>, () => void, (gone: (item: ItemOf<TList>) => boolean) => void] {
   const [settled, setSettled] = useState<PagedSettled<ItemOf<TList>, TList> | null>(null);

   useEffect(() => {
      if (!repository) return;
      let current = true;
      readPage(repository, 0).then(
         (list) => current && setSettled({ attempt, state: { kind: "ready", items: list.items as ItemOf<TList>[], total: list.total, more: "idle", firstPage: list } }),
         (error) =>
            current &&
            setSettled({
               attempt,
               state:
                  error instanceof PreparationReadError && error.unauthenticated
                     ? { kind: "unauthenticated" }
                     : {
                          kind: "failed",
                          featureOff: error instanceof PreparationReadError && preparationFeatureOff(error),
                          status: error instanceof PreparationReadError ? error.status : null,
                          code: error instanceof PreparationReadError ? error.code : null,
                       },
            })
      );
      return () => {
         current = false;
      };
      // Same reasoning as usePreparationRead: the attempt key decides whether a settlement still counts.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [repository, attempt]);

   const showMore = () => {
      if (!repository || !settled) return;
      const base = settled;
      const baseState = settled.state;
      if (baseState.kind !== "ready" || baseState.more === "loading") return;
      setSettled({ ...base, state: { ...baseState, more: "loading" } });
      readPage(repository, baseState.items.length).then(
         (list) =>
            setSettled((current) => {
               // Only the settlement this click belongs to may append: a retry in between invalidates it.
               if (!current || current.attempt !== base.attempt || current.state.kind !== "ready") return current;
               return { ...current, state: { ...current.state, items: [...current.state.items, ...(list.items as ItemOf<TList>[])], total: list.total, more: "idle" } };
            }),
         (error) =>
            setSettled((current) => {
               if (!current || current.attempt !== base.attempt || current.state.kind !== "ready") return current;
               if (error instanceof PreparationReadError && error.unauthenticated) return { ...current, state: { kind: "unauthenticated" } };
               return { ...current, state: { ...current.state, more: "failed" } };
            })
      );
   };

   /* Rows deleted from inside the list must leave the loaded window, not just the screen: the next page is
      read at the loaded count as its offset, and the server has already shifted the remaining rows up by the
      same count, so keeping a ghost row here would skip exactly one row per deletion. */
   const removeItems = (gone: (item: ItemOf<TList>) => boolean) =>
      setSettled((current) => {
         if (!current || current.attempt !== attempt || current.state.kind !== "ready") return current;
         const kept = current.state.items.filter((item) => !gone(item));
         const removed = current.state.items.length - kept.length;
         if (removed === 0) return current;
         return { ...current, state: { ...current.state, items: kept, total: Math.max(current.state.total - removed, 0) } };
      });

   const state: PagedState<ItemOf<TList>, TList> = !repository || !settled || settled.attempt !== attempt ? { kind: "loading" } : settled.state;
   return [state, showMore, removeItems];
}

/** The list footer every paginated preparation list shares: the honest count and the way to read on. */
export function ListFooter({ shown, total, more, onShowMore }: { shown: number; total: number; more: "idle" | "loading" | "failed"; onShowMore: () => void }) {
   if (shown >= total) return null;
   return (
      <div className="mt-4">
         <p className="m-0 text-supporting text-muted-foreground">
            Showing {shown} of {total}
         </p>
         <button
            type="button"
            onClick={onShowMore}
            disabled={more === "loading"}
            className="mt-2 inline-flex min-h-11 cursor-pointer items-center rounded-full border border-border px-5 text-[15px] font-medium text-foreground transition-micro hover:bg-muted disabled:cursor-default disabled:opacity-60"
         >
            {more === "loading" ? "Reading…" : more === "failed" ? "Show more — the last read failed, try again" : "Show more"}
         </button>
      </div>
   );
}
