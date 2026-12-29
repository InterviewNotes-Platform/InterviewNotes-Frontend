import { PageContainer } from "@/components/layout/PageContainer";

/**
 * What every preparation page says when the build carries no API URL and so no client exists: the space
 * is not available right now. Nothing here pretends otherwise — no empty dashboard, no synthetic numbers.
 */
export function PreparationUnavailable() {
   return (
      <div data-reader data-reader-surface="desk">
         <PageContainer as="main" className="py-10 md:py-14">
            <div className="mx-auto max-w-3xl">
               <h1 className="m-0 text-title text-balance">Preparation.</h1>
               <p className="mt-4 mb-0 text-body text-pretty text-muted-foreground">The preparation space is not available right now.</p>
            </div>
         </PageContainer>
      </div>
   );
}
