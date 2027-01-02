import { Children, Fragment, cloneElement, isValidElement, type ComponentPropsWithoutRef, type ElementType, type ReactElement, type ReactNode } from "react";
import ReactMarkdown, { type Components, type ExtraProps } from "react-markdown";
import remarkGfm from "remark-gfm";
import { followupLeadIn } from "@/lib/followup";

type Block = Record<string, unknown>;

/** `**bold**`, `*italic*` and `` `code` `` as elements; everything else is text. Nothing is parsed as markup or HTML, so a prompt cannot inject any. */
function inline(text: string): ReactNode[] {
   const nodes: ReactNode[] = [];
   const pattern = /(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|`[^`]+`)/g;
   let last = 0;
   let key = 0;
   for (const match of text.matchAll(pattern)) {
      if (match.index > last) nodes.push(text.slice(last, match.index));
      const token = match[0];
      if (token.startsWith("**")) nodes.push(<strong key={key++}>{token.slice(2, -2)}</strong>);
      else if (token.startsWith("`")) nodes.push(<code key={key++}>{token.slice(1, -1)}</code>);
      else nodes.push(<em key={key++}>{token.slice(1, -1)}</em>);
      last = match.index + token.length;
   }
   if (last < text.length) nodes.push(text.slice(last));
   return nodes;
}

function followupNodes(children: ReactNode): ReactNode | null {
   const nodes = Children.toArray(children);
   const first = nodes[0];
   const found = typeof first === "string" ? followupLeadIn(first) : null;
   if (!found) return null;
   return [
      <span key="lead" className="font-semibold">
         {found.leadIn}
      </span>,
      found.rest,
      ...nodes.slice(1),
   ];
}

/** One list line, the follow-up display rule applied: the lead-in in weight 600, the rest in normal weight. */
function liText(text: string): ReactNode[] {
   const found = followupLeadIn(text);
   if (!found) return inline(text);
   return [
      <span key="lead" className="font-semibold">
         {found.leadIn}
      </span>,
      ...inline(found.rest),
   ];
}

function followupLi({ node, children, ...props }: ComponentPropsWithoutRef<"li"> & ExtraProps) {
   void node;
   const direct = followupNodes(children);
   if (direct) return <li {...props}>{direct}</li>;
   const nodes = Children.toArray(children);
   let done = false;
   const rewritten = nodes.map((child) => {
      if (done || !isValidElement(child)) return child;
      const inside = followupNodes((child.props as { children?: ReactNode }).children);
      if (!inside) return child;
      done = true;
      return cloneElement(child as ReactElement<{ children?: ReactNode }>, undefined, inside);
   });
   return <li {...props}>{rewritten}</li>;
}

function paragraphs(text: string, keyBase: string): ReactNode[] {
   return text
      .split(/\n{2,}/)
      .map((chunk) => chunk.trim())
      .filter(Boolean)
      .map((chunk, index) => {
         const lines = chunk.split("\n");
         const key = `${keyBase}-${index}`;
         if (lines.every((line) => /^\s*[-*]\s+/.test(line))) {
            return (
               <ul key={key} className="my-3 list-disc space-y-1 pl-5">
                  {lines.map((line, i) => (
                     <li key={i}>{liText(line.replace(/^\s*[-*]\s+/, ""))}</li>
                  ))}
               </ul>
            );
         }
         return (
            <p key={key} className="my-3">
               {lines.map((line, i) => (
                  <Fragment key={i}>
                     {i > 0 ? <br /> : null}
                     {inline(line)}
                  </Fragment>
               ))}
            </p>
         );
      });
}

function styled<Tag extends keyof React.JSX.IntrinsicElements>(tag: Tag, className: string) {
   const Element = tag as ElementType;
   return function Styled({ node, ...props }: ComponentPropsWithoutRef<Tag> & ExtraProps) {
      void node;
      return <Element className={className} {...props} />;
   };
}

function shiftedHeading(tag: "h4" | "h5" | "h6", className: string) {
   return function Heading({ node, ...props }: ComponentPropsWithoutRef<"h3"> & ExtraProps) {
      void node;
      const Element = tag;
      return <Element className={className} {...props} />;
   };
}

function httpsOnly(url: string): string {
   return /^https:\/\//i.test(url) ? url : "";
}

function anchor({ node, href, children }: ComponentPropsWithoutRef<"a"> & ExtraProps) {
   void node;
   if (!href) return <span>{children}</span>;
   return (
      <a href={href} target="_blank" rel="noopener noreferrer" className="wrap-anywhere text-primary underline underline-offset-4 decoration-primary/40 transition-micro hover:decoration-primary">
         {children}
      </a>
   );
}

const authoredComponents: Components = {
   p: styled("p", "my-3 wrap-anywhere"),
   ul: styled("ul", "my-3 list-disc space-y-1 pl-5"),
   ol: styled("ol", "my-3 list-decimal space-y-1 pl-5"),
   li: followupLi,
   blockquote: styled("blockquote", "my-4 border-l-2 border-border pl-4 text-muted-foreground wrap-anywhere"),
   h1: shiftedHeading("h4", "mt-6 mb-2 text-subsection font-semibold wrap-anywhere"),
   h2: shiftedHeading("h4", "mt-6 mb-2 text-subsection font-semibold wrap-anywhere"),
   h3: shiftedHeading("h4", "mt-6 mb-2 text-subsection font-semibold wrap-anywhere"),
   h4: shiftedHeading("h5", "mt-5 mb-2 text-body font-semibold wrap-anywhere"),
   h5: shiftedHeading("h6", "mt-4 mb-2 text-body font-semibold wrap-anywhere"),
   h6: shiftedHeading("h6", "mt-4 mb-2 text-body font-semibold wrap-anywhere"),
   a: anchor,
   pre: styled("pre", "my-4 max-w-full overflow-x-auto rounded-md bg-code-surface p-3 text-sm"),
   code: styled("code", "rounded-sm bg-code-surface px-1.5 py-0.5 font-mono text-[0.875em] wrap-anywhere"),
   table: ({ node, ...props }) => {
      void node;
      return (
         <div className="my-4 max-w-full overflow-x-auto">
            <table className="w-full border-collapse text-supporting" {...props} />
         </div>
      );
   },
   th: styled("th", "border-b border-border bg-surface px-3 py-2 text-left align-bottom font-semibold wrap-break-word [&_code]:wrap-break-word"),
   td: styled("td", "border-b border-border px-3 py-2 align-top wrap-break-word [&_code]:wrap-break-word"),
   img: () => null,
};

function authoredMarkdown(text: string, key: string) {
   return (
      <ReactMarkdown key={key} remarkPlugins={[remarkGfm]} components={authoredComponents} urlTransform={httpsOnly} skipHtml>
         {text}
      </ReactMarkdown>
   );
}

function render(blocks: Block[], keyBase: string, authored: boolean): ReactNode[] {
   return blocks.flatMap<ReactNode>((block, index) => {
      const key = `${keyBase}-${index}`;
      if (block.type === "markdown" && typeof block.text === "string") return authored ? [authoredMarkdown(block.text, key)] : paragraphs(block.text, key);
      if ((block.type === "callout" || block.type === "part") && Array.isArray(block.children)) return render(block.children.filter((child): child is Block => typeof child === "object" && child !== null), key, authored);
      return [];
   });
}

/**
 * The prompt of the Problem (`ChallengeOut.prompt`, "the reader's block shape, the givens only"), as plain text with paragraphs, lists and inline
 * emphasis. With `authored`, the same canonical blocks are read as authored markdown for reference material: raw HTML stays skipped and only
 * HTTPS links become links. A block of a shape this does not know is skipped, never rendered as HTML.
 */
export function PromptBlocks({ blocks, authored = false }: { blocks: readonly object[]; authored?: boolean }) {
   // Read defensively whatever the typed contract says: an unknown block shape renders nothing rather than markup.
   return <div className="wrap-anywhere text-body text-foreground">{render(blocks as Block[], "p", authored)}</div>;
}
