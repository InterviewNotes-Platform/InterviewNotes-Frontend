import { render, screen, fireEvent } from "@testing-library/react";
import { createElement, type ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";

// The prefetch prop never reaches the DOM through the real Link, so the mock surfaces it — the pin is
// the prop itself: signed-out pages must not spend server renders prefetching the login page.
vi.mock("next/link", () => ({
   default: ({ prefetch, ...props }: ComponentProps<"a"> & { prefetch?: boolean }) => createElement("a", { "data-prefetch": String(prefetch), ...props }),
}));

import { AccountMenu } from "./AccountMenu";
import { MobileMenu } from "./MobileMenu";

describe("the Sign in links never prefetch the login page", () => {
   it("the header account control carries prefetch={false}", () => {
      render(<AccountMenu user={null} loading={false} onSignOut={vi.fn()} />);
      const link = screen.getByRole("link", { name: "Sign in" });
      expect(link).toHaveAttribute("data-prefetch", "false");
   });

   it("the mobile menu Sign in carries prefetch={false}", () => {
      render(<MobileMenu active={null} user={null} loading={false} onSignOut={vi.fn()} />);
      fireEvent.click(screen.getByRole("button", { name: "Menu" }));
      const link = screen.getByRole("link", { name: "Sign in" });
      expect(link).toHaveAttribute("data-prefetch", "false");
   });
});
