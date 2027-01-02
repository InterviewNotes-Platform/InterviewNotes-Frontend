import { useEffect } from "react";

/**
 * The tab-close warning the preparation editors already wire one at a time: while `armed` is true the browser
 * asks before closing or reloading the tab. Arm it whenever the server may not hold what the composer shows —
 * text typed but not yet synced, a write in the air or failed, a held conflict — and disarm it once the server
 * holds the text. In-app navigation is a separate concern (the composers flush or settle there); this is the
 * full-unload case, where no request can be relied on and the warning is the only protection.
 */
export function useUnloadWarning(armed: boolean) {
   useEffect(() => {
      if (!armed) return;
      const ask = (event: BeforeUnloadEvent) => event.preventDefault();
      window.addEventListener("beforeunload", ask);
      return () => window.removeEventListener("beforeunload", ask);
   }, [armed]);
}
