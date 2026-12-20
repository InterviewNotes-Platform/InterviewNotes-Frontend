import type { ReactNode } from "react";
import { FreshAfterDelete } from "./FreshAfterDelete";

export default function PrepareLayout({ children }: { children: ReactNode }) {
    return <FreshAfterDelete>{children}</FreshAfterDelete>;
}
