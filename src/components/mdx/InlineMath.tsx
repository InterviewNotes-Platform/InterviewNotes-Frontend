import katex from "katex";

function typeset(source: string): string | null {
   try {
      return katex.renderToString(source, { displayMode: false, strict: false, throwOnError: true, trust: false });
   } catch {
      return null;
   }
}

/** One authored inline TeX expression. Malformed input degrades to readable source; it never logs content. */
export function InlineMath({ source }: { source: string }) {
   const html = typeset(source);
   if (html === null) {
      return <code className="rounded-sm bg-code-surface px-1.5 py-0.5 font-mono text-[0.875em]">{source}</code>;
   }
   return <span dangerouslySetInnerHTML={{ __html: html }} />;
}
