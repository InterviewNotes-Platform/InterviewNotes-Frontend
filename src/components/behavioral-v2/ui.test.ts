import { describe, expect, it, vi } from "vitest";
import { failureText, focusSoon } from "./ui";

describe("failureText", () => {
   it("explains a missing AI suggestion verification without exposing key material", () => {
      expect(failureText({ status: "invalid", fields: [{ field: "attestation", reason: "required" }] })).toBe(
         "Not saved: this AI suggestion is missing its verification. Generate the suggestion again, then save it without editing.",
      );
   });

   it("explains key rotation as an invalid AI suggestion verification", () => {
      expect(failureText({ status: "invalid", fields: [{ field: "attestation", reason: "invalid" }] })).toBe(
         "Not saved: this AI suggestion could not be verified. It may have been edited, or the service may have rotated its verification key. Generate the suggestion again, then save it without editing.",
      );
   });

   it("describes Premium denial without calling it a service failure", () => {
      expect(failureText({ status: "entitlement", code: "ai_not_entitled" })).toBe(
         "This feature needs Premium. Nothing was saved or changed; your existing information remains available. Review plans if you want to upgrade.",
      );
   });

   it("keeps ordinary field failures generic", () => {
      expect(failureText({ status: "invalid", fields: [{ field: "title", reason: "required" }] })).toBe("Not saved: title is required.");
   });

   it("maps coded AI errors to exact user-facing messages instead of generic save failures", () => {
      expect(failureText({ status: "ai_error", code: "ai_consent_required" })).toMatch(/needs your consent first/i);
      expect(failureText({ status: "ai_error", code: "ai_disabled" })).toMatch(/isn't available for your account/i);
      expect(failureText({ status: "ai_error", code: "ai_input_too_large" })).toMatch(/too long for AI help/i);
      expect(failureText({ status: "ai_error", code: "ai_quota_exhausted", info: { window: "month" } })).toMatch(/this month's AI help/i);
      expect(failureText({ status: "ai_error", code: "ai_busy", info: { retryAfterSeconds: 20 } })).toMatch(/about 20 seconds/i);
      expect(failureText({ status: "ai_error", code: "ai_unavailable" })).toMatch(/unavailable right now/i);
   });
});

describe("focusSoon", () => {
   const flushFrames = (frames: FrameRequestCallback[][]) => {
      for (const batch of frames.splice(0)) for (const cb of batch) cb(0);
   };
   const withFrames = (run: (flush: () => void) => void) => {
      const frames: FrameRequestCallback[][] = [];
      vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
         frames.push([cb]);
         return frames.length;
      });
      run(() => flushFrames(frames));
      vi.unstubAllGlobals();
   };

   it("moves focus to the target when focus is stranded on a button or the body", () => {
      withFrames((flush) => {
         const button = document.body.appendChild(document.createElement("button"));
         const target = document.body.appendChild(document.createElement("input"));
         button.focus();
         focusSoon(target);
         flush();
         flush();
         expect(document.activeElement).toBe(target);
         button.remove();
         target.remove();
      });
   });

   it("never steals focus out of an editable element the user is typing in", () => {
      withFrames((flush) => {
         const typing = document.body.appendChild(document.createElement("input"));
         const target = document.body.appendChild(document.createElement("input"));
         typing.focus();
         focusSoon(target);
         // The user clicks or tabs into another field before the deferred focus fires.
         flush();
         flush();
         expect(document.activeElement).toBe(typing);
         typing.remove();
         target.remove();
      });
   });

   it("never steals focus out of a textarea or select either", () => {
      withFrames((flush) => {
         const area = document.body.appendChild(document.createElement("textarea"));
         const target = document.body.appendChild(document.createElement("button"));
         area.focus();
         focusSoon(target);
         flush();
         flush();
         expect(document.activeElement).toBe(area);
         area.remove();
         target.remove();
      });
   });
});
