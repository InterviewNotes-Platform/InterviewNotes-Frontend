"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { BehavioralClient, BehavioralResult } from "@/lib/behavioral-v2/client";
import type { Graph } from "@/lib/behavioral-v2/types";
import { failureText } from "./ui";

export type Notice = { tone: "status" | "error"; text: string; seq: number; entitlement?: boolean };

/**
 * The one graph every lens reads. Each write goes through the client and then re-reads the graph, so the screen always
 * shows what the API (or the fake) holds, never an optimistic guess.
 */
export function useBehavioralGraph(client: BehavioralClient) {
   const [graph, setGraph] = useState<Graph | null>(null);
   const [loadError, setLoadError] = useState<string | null>(null);
   const [notice, setNotice] = useState<Notice | null>(null);
   const [busy, setBusy] = useState(false);
   const [revision, setRevision] = useState(0);
   const fingerprintRef = useRef<string | null>(null);

   const remember = useCallback((data: Graph) => {
      const fingerprint = JSON.stringify(data);
      const previous = fingerprintRef.current;
      fingerprintRef.current = fingerprint;
      if (previous !== null && previous !== fingerprint) setRevision((current) => current + 1);
   }, []);

   const reload = useCallback(async () => {
      const result = await client.getGraph();
      if (result.status === "ok") {
         remember(result.data);
         setGraph(result.data);
         setLoadError(null);
      } else {
         setLoadError(failureText(result));
      }
      return result.status === "ok";
   }, [client, remember]);

   useEffect(() => {
      let live = true;
      void client.getGraph().then((result) => {
         if (!live) return;
         if (result.status === "ok") {
            remember(result.data);
            setGraph(result.data);
         } else setLoadError(failureText(result));
      });
      return () => {
         live = false;
      };
   }, [client, remember]);

   const announce = useCallback(
      (tone: Notice["tone"], text: string, options?: { entitlement?: boolean }) =>
         setNotice((n) => ({ tone, text, seq: (n?.seq ?? 0) + 1, ...(options?.entitlement ? { entitlement: true } : {}) })),
      [],
   );

   const run = useCallback(
      async <T,>(action: () => Promise<BehavioralResult<T>>, success: string): Promise<BehavioralResult<T>> => {
         setBusy(true);
         try {
            const result = await action();
            if (result.status === "ok") {
               await reload();
               announce("status", success);
            } else {
               if (result.status === "conflict") await reload();
               announce("error", failureText(result), { entitlement: result.status === "entitlement" });
            }
            return result;
         } finally {
            setBusy(false);
         }
      },
      [reload, announce],
   );

   return { graph, loadError, notice, busy, run, reload, announce, revision };
}

export type GraphActions = Pick<ReturnType<typeof useBehavioralGraph>, "run" | "busy" | "announce">;
