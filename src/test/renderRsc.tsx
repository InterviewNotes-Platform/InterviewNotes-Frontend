import { isValidElement, type ReactNode } from "react";

async function resolveDeep(value: unknown): Promise<unknown> {
   if (Array.isArray(value)) return Promise.all(value.map((child) => resolveDeep(child)));
   if (isValidElement(value)) return resolveRsc(value);
   return value;
}

/**
 * Test helper (P8-RSP-03): resolve the async Server Components of a server-rendered element tree before it is
 * handed to the client-side renderer, which cannot render them itself. A production stream delivers those
 * components' output late inside their `<Suspense>` boundaries; a test awaits the same output up front, so every
 * assertion sees the settled page exactly as a reader does once the stream completes.
 *
 * Only async function components are invoked: they are Server Components, which never hold client hooks or state,
 * so calling them outside React's render is safe. Sync function components (including every client component) are
 * left for the renderer. Element props are resolved recursively — children and slots alike — including the props
 * passed into client components such as the reader shell.
 */
export async function resolveRsc(node: ReactNode): Promise<ReactNode> {
   if (Array.isArray(node)) return Promise.all(node.map((child) => resolveRsc(child)));
   if (!isValidElement(node)) return node;

   const type = node.type as unknown;
   if (typeof type === "function" && type.constructor?.name === "AsyncFunction") {
      return resolveRsc(await (type as (props: unknown) => Promise<ReactNode>)(node.props));
   }

   const props = node.props as Record<string, unknown>;
   const keys = Object.keys(props);
   if (keys.length === 0) return node;
   const entries = await Promise.all(keys.map(async (key) => [key, await resolveDeep(props[key])] as const));
   const next = Object.fromEntries(entries);
   return { ...node, props: next };
}
