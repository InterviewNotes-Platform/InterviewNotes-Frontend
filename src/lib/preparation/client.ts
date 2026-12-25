import type { PreparationRepository } from "./repository";

/**
 * The real preparation client — the one stable object every screen shares. The backend has not landed
 * in dev yet, so there is no client: the seam answers null and every preparation page says the space is
 * not available right now. When the backend ships, this module creates one object implementing the
 * repository contract and answers it for the process's life, so a screen holding it in props never
 * re-reads on a re-render: the object identity never changes.
 */
export function preparationRepository(): PreparationRepository | null {
   return null;
}
