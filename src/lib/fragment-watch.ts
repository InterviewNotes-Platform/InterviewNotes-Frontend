/**
 * Watches the window fragment and re-fires `follow` until it can act on it.
 *
 * The orderings that otherwise lose a deep link permanently:
 *
 * - a hash written before hydration finishes fires its event before any listener exists — the deferred first
 *   follow reads whatever the address holds then, which the root layout's pre-hydration patch keeps intact;
 * - the router writes a client navigation's URL inside an insertion effect, where an update may not be scheduled,
 *   so following is always deferred to a timeout;
 * - content that reaches the document after the first follow leaves the named target absent, and nothing fired
 *   again — the observer re-fires exactly on the absent-to-present transition.
 *
 * Both the Navigation API and `hashchange` are listened to, because implementations differ on which one reports a
 * `location.hash` write; the shared timeout debounces a double report. `follow` must be idempotent.
 */
export function watchFragment(follow: () => void): () => void {
   let timer = window.setTimeout(follow, 0);
   const later = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(follow, 0);
   };

   const navigation = (window as { navigation?: EventTarget }).navigation;
   navigation?.addEventListener("currententrychange", later);
   window.addEventListener("hashchange", later);

   const targetOf = (hash: string) => {
      if (hash.length < 2) return null;
      try {
         return document.getElementById(decodeURIComponent(hash.slice(1)));
      } catch {
         return null;
      }
   };
   const state = { hash: window.location.hash, present: targetOf(window.location.hash) !== null };
   const observer = new MutationObserver(() => {
      const hash = window.location.hash;
      if (hash !== state.hash) {
         state.hash = hash;
         state.present = targetOf(hash) !== null;
         later();
         return;
      }
      if (!state.present && targetOf(hash) !== null) {
         state.present = true;
         later();
      }
   });
   observer.observe(document.documentElement, { childList: true, subtree: true });

   return () => {
      window.clearTimeout(timer);
      navigation?.removeEventListener("currententrychange", later);
      window.removeEventListener("hashchange", later);
      observer.disconnect();
   };
}
