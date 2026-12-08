import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { UnsubscribeClient } from "./UnsubscribeClient";

const mocks = vi.hoisted(() => ({ unsubscribeEmail: vi.fn() }));

vi.mock("@/lib/behavioral-v2/client", () => ({
   createBehavioralClient: () => ({ unsubscribeEmail: mocks.unsubscribeEmail }),
}));

const click = async (el: HTMLElement) => act(async () => void fireEvent.click(el));

beforeEach(() => mocks.unsubscribeEmail.mockReset());

describe("Behavioral V2 email unsubscribe page client", () => {
   it("does not post on load; the deliberate click unsubscribes", async () => {
      mocks.unsubscribeEmail.mockResolvedValue({ status: "ok", data: { unsubscribed: true } });
      render(<UnsubscribeClient token="id.signature" apiUrl="https://api.test" />);
      expect(mocks.unsubscribeEmail).not.toHaveBeenCalled();
      await click(screen.getByRole("button", { name: "Unsubscribe" }));
      expect(mocks.unsubscribeEmail).toHaveBeenCalledWith("id.signature");
      expect(await screen.findByText("You are unsubscribed from weekly check-in email.")).toBeInTheDocument();
   });

   it("shows the safe invalid state for a missing or rejected token", async () => {
      mocks.unsubscribeEmail.mockResolvedValue({ status: "invalid", fields: [{ field: "token", reason: "invalid_value" }] });
      const first = render(<UnsubscribeClient token={null} apiUrl="https://api.test" />);
      expect(screen.getByText("This unsubscribe link is invalid or incomplete.")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Unsubscribe" })).toBeNull();
      first.unmount();

      render(<UnsubscribeClient token="id.bad" apiUrl="https://api.test" />);
      await click(screen.getByRole("button", { name: "Unsubscribe" }));
      expect(await screen.findByText("This unsubscribe link is invalid or incomplete.")).toBeInTheDocument();
   });

   it("reports transport failure without claiming the preference changed", async () => {
      mocks.unsubscribeEmail.mockResolvedValue({ status: "unavailable", cause: "transport" });
      render(<UnsubscribeClient token="id.signature" apiUrl="https://api.test" />);
      await click(screen.getByRole("button", { name: "Unsubscribe" }));
      expect(await screen.findByRole("alert")).toHaveTextContent(/could not be updated/);
      expect(screen.queryByText(/You are unsubscribed/)).toBeNull();
   });
});
