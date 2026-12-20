"use client";

import { Fragment, type ReactNode } from "react";
import { useDataDeletions } from "@/lib/prep/dataDeleted";

/** A Delete all made in another tab starts the open preparation screen again, so nothing deleted stays on it. */
export function FreshAfterDelete({ children }: { children: ReactNode }) {
    return <Fragment key={useDataDeletions()}>{children}</Fragment>;
}
