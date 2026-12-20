import { WorkedDesignReader } from "@/components/catalog/WorkedDesignReader";
import type { ItemNavigationCore } from "@/lib/catalog/navigation";
import type { CatalogItem } from "@/lib/catalog/types";

/**
 * A readable Problem is a worked design in Study mode (FE-3R §7): one reading column, static Level-0 chapters and
 * a handoff to the separate Practice workspace. Nothing is fetched here, so a locked Problem (which never reaches this
 * page) loads no body, Track or relations. The home Track's contents are the reader shell's rail, sidebar and Track sheet.
 */
export function ProblemPage({ item, navigation, stayOnDeployment }: { item: CatalogItem; navigation: ItemNavigationCore | null; stayOnDeployment: boolean }) {
   return <WorkedDesignReader item={item} navigation={navigation} stayOnDeployment={stayOnDeployment} />;
}
