import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SearchEntry } from "./SearchEntry";

vi.mock("next/navigation", () => ({ usePathname: () => "/" }));
const chunk = vi.hoisted(() => ({ fails: true }));
vi.mock("./SearchPalette", () => ({
   get default() {
      if (chunk.fails) throw new Error("chunk did not load");
      return () => <input aria-label="palette" />;
   },
}));

describe("search dialog before its palette", () => {
   it("is up at once, says when the palette cannot load, and recovers on Try again", async () => {
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      render(<SearchEntry />);
      fireEvent.click(screen.getByRole("button", { name: "Search the library" }));
      // The page is already inert, so the dialog has to be there to hold the focus.
      expect(screen.getByRole("dialog", { name: "Search the library" })).toHaveTextContent("Loading search…");
      expect(screen.getByRole("button", { name: "Close" })).toHaveFocus();
      expect(await screen.findByRole("alert")).toHaveTextContent("Search isn't available right now.");

      chunk.fails = false;
      screen.getByRole("button", { name: "Try again" }).focus();
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(screen.getByRole("dialog")).toHaveFocus();
      expect(await screen.findByRole("textbox", { name: "palette" })).toBeInTheDocument();
      fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(screen.getByRole("button", { name: "Search the library" })).toBeInTheDocument();
      logged.mockRestore();
   });
});
