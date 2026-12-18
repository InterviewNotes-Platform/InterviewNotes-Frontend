/** Lets an entry point elsewhere on the page (the mobile tab bar) open the one palette the header holds. */
export const OPEN_SEARCH_EVENT = "in:open-search";

export const openSearch = () => window.dispatchEvent(new Event(OPEN_SEARCH_EVENT));
