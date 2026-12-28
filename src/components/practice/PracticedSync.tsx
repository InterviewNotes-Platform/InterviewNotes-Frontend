"use client";

import { useLayoutEffect } from "react";
import { syncPracticedAttribute } from "@/lib/practice/practiced";

/**
 * The client-navigation half of the first-visit choice (MO-1 v1.1 §4): as Practice mounts after a client-side
 * navigation, the html record is set or removed from the device flag in a layout effect — before that paint,
 * the exact mirror of the pre-paint script on a full load. This is the only runtime writer of the record:
 * nothing changes it while the page is on screen, and a storage event from another tab does not either.
 */
export function PracticedSync() {
   useLayoutEffect(() => {
      syncPracticedAttribute();
   }, []);
   return null;
}
