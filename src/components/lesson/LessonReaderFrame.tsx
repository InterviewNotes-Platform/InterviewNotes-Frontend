"use client";

import type { ReactNode } from "react";
import { useReaderMode, useReaderSize } from "@/components/reader/readerState";

/**
 * The Lesson's editorial frame (P8-T27): the `[data-lesson-reader]` scope, its chapter counters, and Read's text size, which
 * the shell owns and remembers on the device (FE-3 §7.3.1). The size applies in Read only; unchosen, the page keeps its own.
 */
export function LessonReaderFrame({ chapters, children }: { chapters: number; children: ReactNode }) {
   const mode = useReaderMode();
   const chosen = useReaderSize();
   return (
      <div
         data-lesson-reader=""
         data-read-size={mode === "read" && chosen !== null ? chosen : undefined}
         className="mx-auto w-full max-w-reading"
         style={{ counterReset: `lesson-chapters-total ${chapters} lesson-chapter lesson-table lesson-figure` }}
      >
         {children}
      </div>
   );
}
