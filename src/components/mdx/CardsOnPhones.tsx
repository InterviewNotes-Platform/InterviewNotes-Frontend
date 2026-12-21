import React from "react";

/**
 * The N6 cards form of an opt-in table (approved FE-3L §5.6): below 640 px the table renders as a
 * list of cards — the first column is the card title, every other column a label above its value —
 * inside `<ul aria-label="<table caption>">` with a `<dl>` per card. Exactly one of the two forms is
 * exposed per size class: the other is `display: none`, so it is absent from the accessibility tree
 * and never announced or visible beside its sibling.
 *
 * The card content is derived from the table's own rendered children, so inline markdown inside cells
 * (code, emphasis, links) survives into the cards.
 */

interface TableShape {
   caption: React.ReactNode;
   headers: React.ReactNode[];
   rows: React.ReactNode[][];
}

function childrenOf(node: React.ReactNode): React.ReactElement[] {
   if (!React.isValidElement(node)) return [];
   const kids = (node.props as { children?: React.ReactNode }).children;
   return React.Children.toArray(kids).filter((child): child is React.ReactElement => React.isValidElement(child));
}

function typeOf(node: React.ReactNode): string {
   return React.isValidElement(node) ? String(node.type) : "";
}

/** Reads a rendered `<table>`'s caption, header cells and body rows out of its React children. */
export function readTableShape(tableChildren: React.ReactNode): TableShape | null {
   const parts = React.Children.toArray(tableChildren).filter(React.isValidElement);
   let caption: React.ReactNode = null;
   const headers: React.ReactNode[] = [];
   const rows: React.ReactNode[][] = [];
   for (const part of parts) {
      const tag = typeOf(part);
      if (tag === "caption") {
         caption = (part.props as { children?: React.ReactNode }).children ?? null;
      } else if (tag === "thead") {
         for (const tr of childrenOf(part)) {
            if (typeOf(tr) !== "tr") continue;
            for (const cell of childrenOf(tr)) {
               if (typeOf(cell) === "th") headers.push((cell.props as { children?: React.ReactNode }).children ?? null);
            }
         }
      } else if (tag === "tbody") {
         for (const tr of childrenOf(part)) {
            if (typeOf(tr) !== "tr") continue;
            const row: React.ReactNode[] = [];
            for (const cell of childrenOf(tr)) {
               if (typeOf(cell) === "td" || typeOf(cell) === "th") row.push((cell.props as { children?: React.ReactNode }).children ?? null);
            }
            if (row.length) rows.push(row);
         }
      }
   }
   if (!headers.length || !rows.length) return null;
   return { caption, headers, rows };
}

function textOf(node: React.ReactNode): string {
   if (node == null || typeof node === "boolean") return "";
   if (typeof node === "string" || typeof node === "number") return String(node);
   if (Array.isArray(node)) return node.map(textOf).join("");
   if (React.isValidElement(node)) return textOf((node.props as { children?: React.ReactNode }).children);
   return "";
}

interface CardsOnPhonesProps {
   /** The table's rendered children (thead/tbody/caption), exactly as react-markdown passes them. */
   children?: React.ReactNode;
   /** Props for the desktop `<table>` element itself (class names from the markdown renderer). */
   tableProps?: React.HTMLAttributes<HTMLTableElement>;
}

export function CardsOnPhones({ children, tableProps }: CardsOnPhonesProps) {
   const shape = readTableShape(children);
   if (!shape) {
      // Not a shaped table (no header row or no body rows): render the plain table at every width,
      // exactly as an unmarked table would render — nothing is ever lost.
      return (
         <table className="w-full border-collapse text-supporting" {...tableProps}>
            {children}
         </table>
      );
   }
   const labelText = textOf(shape.caption);
   return (
      <>
         <div className="hidden min-[640px]:block">
            <table className="w-full border-collapse text-supporting" {...tableProps}>
               {children}
            </table>
         </div>
         <ul
            aria-label={labelText || "Table as cards"}
            className="min-[640px]:hidden my-6 list-none space-y-3 p-0"
         >
            {shape.rows.map((row, index) => (
               <li key={index} className="rounded-xl border border-border bg-[var(--raised)] px-4 py-3">
                  <div className="mb-2 text-sm font-semibold text-foreground">{row[0]}</div>
                  <dl className="space-y-2">
                     {shape.headers.slice(1).map((header, column) =>
                        row[column + 1] === undefined ? null : (
                           <div key={column}>
                              <dt className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{header}</dt>
                              <dd className="text-sm leading-relaxed text-foreground [&_p]:my-0">{row[column + 1]}</dd>
                           </div>
                        ),
                     )}
                  </dl>
               </li>
            ))}
         </ul>
      </>
   );
}
