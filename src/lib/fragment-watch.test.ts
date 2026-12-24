import { waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { watchFragment } from "./fragment-watch";

const tick = () => new Promise((resolve) => setTimeout(resolve, 10));

afterEach(() => {
   window.location.hash = "";
   document.getElementById("late-target")?.remove();
});

describe("watchFragment", () => {
   it("follows the fragment written before the watch starts", async () => {
      window.location.hash = "#late-target";
      const target = document.createElement("div");
      target.id = "late-target";
      document.body.appendChild(target);
      const follow = vi.fn();
      const stop = watchFragment(follow);
      await waitFor(() => expect(follow).toHaveBeenCalled());
      stop();
   });

   it("re-fires when a target that was absent reaches the document later", async () => {
      window.location.hash = "#late-target";
      const follow = vi.fn();
      const stop = watchFragment(follow);
      await waitFor(() => expect(follow).toHaveBeenCalled());
      const callsBeforeArrival = follow.mock.calls.length;
      // The named target is absent, so the observer stays armed: when it is streamed in, follow fires again.
      const target = document.createElement("div");
      target.id = "late-target";
      document.body.appendChild(target);
      await waitFor(() => expect(follow.mock.calls.length).toBeGreaterThan(callsBeforeArrival));
      stop();
   });

   it("follows a hashchange written after load", async () => {
      const follow = vi.fn();
      const stop = watchFragment(follow);
      await waitFor(() => expect(follow).toHaveBeenCalled());
      follow.mockClear();
      window.location.hash = "#late-target";
      window.dispatchEvent(new HashChangeEvent("hashchange"));
      await waitFor(() => expect(follow).toHaveBeenCalled());
      stop();
   });

   it("stops firing after the watch is released", async () => {
      window.location.hash = "#late-target";
      const follow = vi.fn();
      const stop = watchFragment(follow);
      stop();
      follow.mockClear();
      const target = document.createElement("div");
      target.id = "late-target";
      document.body.appendChild(target);
      await tick();
      expect(follow).not.toHaveBeenCalled();
   });
});
