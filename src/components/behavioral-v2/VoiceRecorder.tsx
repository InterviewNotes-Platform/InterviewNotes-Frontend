"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { BehavioralClient } from "@/lib/behavioral-v2/client";
import type { VoiceConsentStatus } from "@/lib/behavioral-v2/types";
import { blobToMonoPcmWav, VoiceConversionError } from "@/lib/behavioral-v2/voiceWav";
import { focusSoon } from "./ui";

type Props = {
   client: BehavioralClient;
   sessionId: string;
   disabled: boolean;
   onTranscript?: (transcript: string) => void;
   recordingEnabled?: boolean;
   fallbackFocus?: { current: HTMLElement | null };
};

type Phase = "idle" | "starting" | "recording" | "processing";
const FALLBACK = "The typed answer box remains fully usable.";

/** Fake-only voice capture: a deliberate gesture, memory-only MediaRecorder clip, editable transcript, typed fallback. */
export function VoiceRecorder({ client, sessionId, disabled, onTranscript, recordingEnabled = true, fallbackFocus }: Props) {
   const [consent, setConsent] = useState<VoiceConsentStatus | null>(null);
   const [loadError, setLoadError] = useState<string | null>(null);
   const [error, setError] = useState<string | null>(null);
   const [phase, setPhase] = useState<Phase>("idle");
   const [pending, setPending] = useState(false);
   const [declined, setDeclined] = useState(false);
   const recorderRef = useRef<MediaRecorder | null>(null);
   const streamRef = useRef<MediaStream | null>(null);
   const chunksRef = useRef<Blob[]>([]);
   const timerRef = useRef<number | null>(null);
   const mountedRef = useRef(true);
   const startingRef = useRef(false);
   const startAttemptRef = useRef(0);
   const consentAcceptedRef = useRef(false);
   const acceptButton = useRef<HTMLButtonElement>(null);
   const reviewButton = useRef<HTMLButtonElement>(null);
   const recordButton = useRef<HTMLButtonElement>(null);

   useEffect(() => {
      let live = true;
      void client.getVoiceConsent().then((result) => {
         if (!live) return;
         if (result.status === "ok") setConsent(result.data);
         else setLoadError(`Voice transcription is unavailable. ${FALLBACK}`);
      });
      return () => {
         live = false;
      };
   }, [client]);

   const clearTimer = useCallback(() => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = null;
   }, []);

   const cleanupCapture = useCallback(() => {
      clearTimer();
      const recorder = recorderRef.current;
      if (recorder && recorder.state !== "inactive") {
         recorder.onstop = null;
         recorder.ondataavailable = null;
         recorder.stop();
      }
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      recorderRef.current = null;
      chunksRef.current = [];
   }, [clearTimer]);

   useEffect(() => {
      consentAcceptedRef.current = consent?.accepted === true;
   }, [consent]);

   useEffect(() => {
      mountedRef.current = true;
      return () => {
         mountedRef.current = false;
         cleanupCapture();
      };
   }, [cleanupCapture]);

   const finish = useCallback(
      async (recorder: MediaRecorder) => {
         setPhase("processing");
         clearTimer();
         let clip: Blob | null = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
         chunksRef.current = [];
         try {
            const wav = await blobToMonoPcmWav(clip);
            clip = null; // discard the browser-encoded audio before the network wait finishes
            const result = await client.transcribePracticeTurn(sessionId, wav);
            if (result.status === "ok") {
               if (consentAcceptedRef.current) {
                  onTranscript?.(result.data.transcript);
                  setError(null);
               } else {
                  setError(`Voice consent was withdrawn before the transcript returned. Nothing was added. ${FALLBACK}`);
               }
            } else if (result.status === "unauthenticated") {
               setError(`Your session has ended. Sign in again, then try again. ${FALLBACK}`);
            } else {
               setError(`Voice transcription failed or consent was withdrawn. Nothing was saved. ${FALLBACK}`);
            }
         } catch (cause) {
            setError(`${cause instanceof VoiceConversionError ? cause.message : "The recording could not be converted."} ${FALLBACK}`);
         } finally {
            clip = null;
            cleanupCapture();
            setPhase("idle");
         }
      },
      [cleanupCapture, clearTimer, client, onTranscript, sessionId],
   );

   const stop = useCallback(() => {
      const recorder = recorderRef.current;
      if (recorder && recorder.state !== "inactive") recorder.stop();
   }, []);

   const start = async () => {
      if (startingRef.current || phase !== "idle" || disabled || pending) return;
      setError(null);
      if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
         setError(`This browser does not support microphone recording. ${FALLBACK}`);
         return;
      }
      startingRef.current = true;
      const attempt = ++startAttemptRef.current;
      setPhase("starting");
      try {
         const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
         if (!mountedRef.current || attempt !== startAttemptRef.current || !consentAcceptedRef.current) {
            stream.getTracks().forEach((track) => track.stop());
            return;
         }
         streamRef.current = stream;
         const recorder = new MediaRecorder(stream);
         recorderRef.current = recorder;
         chunksRef.current = [];
         recorder.ondataavailable = (event) => {
            if (event.data.size) chunksRef.current.push(event.data);
         };
         recorder.onstop = () => void finish(recorder);
         recorder.start();
         setPhase("recording");
         timerRef.current = window.setTimeout(stop, 60_000);
      } catch {
         cleanupCapture();
         if (mountedRef.current) setError(`The microphone was unavailable or permission was denied. ${FALLBACK}`);
      } finally {
         startingRef.current = false;
         if (mountedRef.current) setPhase((current) => (current === "starting" ? "idle" : current));
      }
   };

   const accept = async () => {
      if (!consent?.required_version) return;
      setPending(true);
      setError(null);
      const result = await client.acceptVoiceConsent(consent.required_version);
      if (result.status === "ok") {
         consentAcceptedRef.current = result.data.accepted === true;
         setConsent(result.data);
         setDeclined(false);
         focusSoon(() => recordButton.current);
      } else setError(`Voice consent could not be recorded. ${FALLBACK}`);
      setPending(false);
   };

   const withdraw = async () => {
      setPending(true);
      setError(null);
      const result = await client.withdrawVoiceConsent();
      if (result.status === "ok") {
         startAttemptRef.current += 1;
         consentAcceptedRef.current = false;
         cleanupCapture();
         setPhase((current) => (current === "starting" || current === "recording" ? "idle" : current));
         setConsent(result.data);
         focusSoon(() => (acceptButton.current?.disabled ? (fallbackFocus?.current ?? null) : (acceptButton.current ?? fallbackFocus?.current ?? null)));
      } else setError(`Voice consent could not be withdrawn. ${FALLBACK}`);
      setPending(false);
   };

   if (loadError) return <p role="alert" className="rounded-lg border border-border p-3 text-sm">{loadError}</p>;
   if (!consent) return <p role="status" className="text-muted-foreground text-sm">Checking voice consent…</p>;

   if (!consent.accepted) {
      if (!recordingEnabled) return null;
      return (
         <div className="space-y-3 rounded-xl border border-border p-3" role="group" aria-label="Voice consent">
            <div className="space-y-1">
               <h4 className="font-semibold">Separate voice consent</h4>
               <p className="text-muted-foreground text-sm">
                  Voice transcription is optional and separate from other AI consent. In this lane a deterministic local fake transcribes a memory-only clip; no real provider is called. Final legal copy, provider region, retention, capacity and cost review remain open.
               </p>
               <p className="text-muted-foreground text-sm">Raw audio is never stored. The returned transcript appears here only as editable text until you deliberately add the answer. {FALLBACK}</p>
            </div>
            {error ? <p role="alert" className="rounded-lg border border-destructive/40 p-3 text-sm">{error}</p> : null}
            {declined ? (
               <div className="flex flex-wrap items-center gap-2">
                  <span className="text-muted-foreground text-sm">Voice consent was not accepted. Type the answer below instead.</span>
                  <Button
                     ref={reviewButton}
                     type="button"
                     variant="ghost"
                     size="sm"
                     onClick={() => {
                        setDeclined(false);
                        focusSoon(() => acceptButton.current);
                     }}
                  >
                     Review voice consent
                  </Button>
               </div>
            ) : (
               <div className="flex flex-wrap gap-2">
                  <Button ref={acceptButton} type="button" size="sm" disabled={pending || !consent.voice_available || !consent.required_version} onClick={() => void accept()}>
                     Accept voice consent
                  </Button>
                  <Button
                     type="button"
                     variant="ghost"
                     size="sm"
                     onClick={() => {
                        setDeclined(true);
                        focusSoon(() => reviewButton.current);
                     }}
                  >
                     Type instead
                  </Button>
                  {!consent.voice_available ? <span className="text-muted-foreground self-center text-sm">Voice is unavailable in this configuration. {FALLBACK}</span> : null}
               </div>
            )}
         </div>
      );
   }

   if (!recordingEnabled) {
      return (
         <div className="space-y-3 rounded-xl border border-border p-3" role="group" aria-label="Voice consent">
            <div className="space-y-1">
               <h4 className="font-semibold">Voice consent</h4>
               <p className="text-muted-foreground text-sm">Voice consent remains active. This session is full, so no further recording is offered here.</p>
            </div>
            {error ? <p role="alert" className="rounded-lg border border-destructive/40 p-3 text-sm">{error}</p> : null}
            <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => void withdraw()}>Withdraw voice consent</Button>
         </div>
      );
   }

   return (
      <div className="space-y-3 rounded-xl border border-border p-3" role="group" aria-label="Voice recorder">
         <div className="space-y-1">
            <h4 className="font-semibold">Record an answer</h4>
            <p className="text-muted-foreground text-sm">
               Recording stops by 60 seconds, is converted in browser memory, and is discarded after the fake transcription request. Only edited text you add becomes part of the session.
            </p>
         </div>
         {error ? <p role="alert" className="rounded-lg border border-destructive/40 p-3 text-sm">{error}</p> : null}
         <div className="flex flex-wrap items-center gap-2">
            {phase === "recording" ? (
               <Button type="button" variant="destructive" size="sm" onClick={stop}>Stop recording</Button>
            ) : (
               <Button ref={recordButton} type="button" variant="outline" size="sm" disabled={disabled || pending || phase !== "idle"} onClick={() => void start()}>
                  {phase === "starting" ? "Requesting microphone…" : phase === "processing" ? "Transcribing…" : "Record answer"}
               </Button>
            )}
            <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => void withdraw()}>Withdraw voice consent</Button>
            <span role="status" className="text-muted-foreground text-sm">
               {phase === "starting" ? "Requesting microphone…" : phase === "recording" ? "Recording…" : phase === "processing" ? "Converting and transcribing…" : "Not recording"}
            </span>
         </div>
      </div>
   );
}
