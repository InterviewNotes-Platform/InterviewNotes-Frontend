import { BottomTabBar } from "@/components/layout/BottomTabBar";
import { Header } from "@/components/layout/Header";
import { SkipLink } from "@/components/layout/SkipLink";
import { ReaderToolStoreProvider } from "@/components/reader/readerState";

export const MAIN_CONTENT_ID = "main-content";

/** Skip link, header and a focus target around the page; each page keeps its own `<main>`. The reader's tab-level study-tool store wraps the pages. */
export function AppShell({ children }: { children: React.ReactNode }) {
    return (
        <>
            <SkipLink target={MAIN_CONTENT_ID} />
            <Header />
            <div id={MAIN_CONTENT_ID} tabIndex={-1} className="scroll-mt-16 outline-none">
                <ReaderToolStoreProvider>{children}</ReaderToolStoreProvider>
            </div>
            <BottomTabBar />
        </>
    );
}
