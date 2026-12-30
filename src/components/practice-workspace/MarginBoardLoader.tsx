"use client";

import dynamic from "next/dynamic";
import type { ComponentProps } from "react";
import type { MarginBoard } from "./MarginBoard";

/**
 * The margin board, dynamically imported like the editor itself: React Flow and the editor's styles stay in the attempt
 * route's own chunk, never on home, catalog, readers or Prepare.
 */
const Board = dynamic(() => import("./MarginBoard").then((module) => module.MarginBoard), {
   ssr: false,
   loading: () => (
      <p role="status" className="py-12 text-center text-body text-muted-foreground">
         Loading the design canvas…
      </p>
   ),
});

export function MarginBoardLoader(props: ComponentProps<typeof MarginBoard>) {
   return <Board {...props} />;
}
