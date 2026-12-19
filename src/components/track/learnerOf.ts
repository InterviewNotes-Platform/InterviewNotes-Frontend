/** The token's user, so a token refresh is not another learner; a token that names none stands for itself. */
export function learnerOf(token: string | null): string | null {
   try {
      return token && ((JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))) as { sub?: string }).sub ?? token);
   } catch {
      return token;
   }
}
