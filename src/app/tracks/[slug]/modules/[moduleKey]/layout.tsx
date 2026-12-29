import type { ReactNode } from "react";
import { ModuleRouteGuard } from "@/app/_catalog/CatalogRouteGuard";

export default async function Layout({ children, params }: { children: ReactNode; params: Promise<{ slug: string; moduleKey: string }> }) {
   const { slug, moduleKey } = await params;
   return (
      <ModuleRouteGuard slug={slug} moduleKey={moduleKey}>
         {children}
      </ModuleRouteGuard>
   );
}
