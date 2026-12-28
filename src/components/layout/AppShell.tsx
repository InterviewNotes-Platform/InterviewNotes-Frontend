import { BottomTabBar } from "@/components/layout/BottomTabBar";
import { Header } from "@/components/layout/Header";
import { SkipLink } from "@/components/layout/SkipLink";
import { ReaderToolStoreProvider } from "@/components/reader/readerState";
import { MainEnter } from "@/components/layout/MainEnter";

export const MAIN_CONTENT_ID = "main-content";

/** Skip link, header and a focus target around the page; each page keeps its own `<main>`. The reader's tab-level study-tool store wraps the pages. */
export function AppShell({ children }: { children: React.ReactNode }) {
    return (
        <>
            <SkipLink target={MAIN_CONTENT_ID} />
            <Header />
            {/* MainEnter renders the focus-target wrapper: the page-change settle (P8) lands on it, so the
                server HTML stays exactly as rendered and only a client navigation ever carries the attribute. */}
            <MainEnter id={MAIN_CONTENT_ID}>
                <ReaderToolStoreProvider>{children}</ReaderToolStoreProvider>
            </MainEnter>
            <BottomTabBar />
        </>
    );
}
