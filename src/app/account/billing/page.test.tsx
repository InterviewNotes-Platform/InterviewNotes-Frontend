import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import AccountBillingPage, { metadata } from "./page";

describe("/account/billing", () => {
   it("is private, not indexed, and renders in the billing visual scope", () => {
      render(<AccountBillingPage />);
      expect(metadata.robots).toEqual({ index: false, follow: false });
      expect(metadata.referrer).toBe("no-referrer");
      expect(document.querySelector("[data-pricing]")).not.toBeNull();
      expect(document.querySelector("[data-reader]")).toBeNull();
      expect(screen.getByRole("main")).toBeInTheDocument();
      expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
   });
});
