"use client";

import { ChevronDown, Minus, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { PreparationRepository } from "@/lib/preparation/repository";
import { PreparationReadError } from "@/lib/preparation/real-client";
import type { CompletionKind, GoalProgress, GoalWindow, PreparationGoalPatch, PreparationProfile } from "@/lib/preparation/types";
import { COMPLETION_KIND_ICON, COMPLETION_KIND_TEXT } from "./presentation";

function KindIcon({ kind, size = 22 }: { kind: CompletionKind; size?: number }) {
   const Icon = COMPLETION_KIND_ICON[kind];
   return <Icon size={size} strokeWidth={1.9} aria-hidden="true" />;
}

function CountsDisclosure() {
   return (
      <details className="group mt-2">
         <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-supporting font-semibold text-muted-foreground [&::-webkit-details-marker]:hidden">
            What counts
            <ChevronDown size={17} aria-hidden="true" className="transition-transform group-open:rotate-180" />
         </summary>
         <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-x-4 gap-y-2 pt-1 pb-2 text-supporting text-foreground">
            {(Object.keys(COMPLETION_KIND_TEXT) as CompletionKind[]).map((kind) => (
               <span key={kind} className="flex items-center gap-2 text-primary">
                  <KindIcon kind={kind} size={20} />
                  <span className="text-foreground">{COMPLETION_KIND_TEXT[kind]}</span>
               </span>
            ))}
         </div>
      </details>
   );
}

function GoalStones({ window }: { window: GoalWindow }) {
   const goal = window.goal_items ?? 0;
   if (window.completion_events_truncated) {
      return (
         <div className="mt-3 rounded-xl border border-border bg-background px-4 py-3 text-supporting text-muted-foreground">
            <span className="font-semibold text-foreground">{window.completed_items}</span> completed today. The ordered row is too long to show as stones, so the complete count is shown instead.
         </div>
      );
   }
   const events = window.completion_events;
   const count = Math.max(goal, events.length);
   const compact = count > 5;
   const label = goal ? `${events.length} of ${goal} today` : `${events.length} today`;
   if (count === 0) return <p className="mt-3 mb-0 text-supporting text-muted-foreground">Nothing counted yet today.</p>;
   return (
      <div role="img" aria-label={label} className={`relative mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 py-2 ${compact ? "" : "justify-around flex-nowrap"}`}>
         {!compact ? (
            <svg viewBox="0 0 400 76" preserveAspectRatio="none" aria-hidden="true" className="pointer-events-none absolute top-1 left-0 h-[76px] w-full text-[#a0714a] dark:text-[#b08865]">
               <path vectorEffect="non-scaling-stroke" d="M0 38C40 10 80 60 130 38S220 14 270 38s90 14 130 0" fill="none" stroke="currentColor" strokeWidth="2.5" />
            </svg>
         ) : null}
         {Array.from({ length: count }, (_, index) => {
            const event = events[index];
            return (
               <span
                  key={index}
                  className={`relative grid place-items-center rounded-[47%_53%_55%_45%/55%_48%_52%_45%] border-2 ${
                     compact ? "h-10 w-10" : "h-11 w-11 sm:h-14 sm:w-15"
                  } ${event ? "border-[#6d7f90] bg-[#dfe5ea] text-primary dark:border-[#75879a] dark:bg-[#2b3035]" : "border-dashed border-input bg-background text-muted-foreground"}`}
                  style={{ transform: compact ? undefined : index % 2 ? "translateY(7px) rotate(3deg)" : "translateY(-7px) rotate(-4deg)" }}
               >
                  {event ? <KindIcon kind={event.kind} size={compact ? 20 : 22} /> : null}
               </span>
            );
         })}
      </div>
   );
}

function WeekRow({ window }: { window: GoalWindow }) {
   if (window.completion_events_truncated) {
      return (
         <p className="mt-3 mb-0 text-supporting text-muted-foreground">
            <span className="font-semibold text-foreground">{window.completed_items}</span>
            {window.goal_items ? ` of ${window.goal_items}` : ""} this week. The ordered row is too long to show as icons, so the complete count is shown instead.
         </p>
      );
   }
   const events = window.completion_events;
   return (
      <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-primary">
         {events.map((event, index) => (
            <span key={`${event.completed_at}:${event.kind}:${index}`} title={COMPLETION_KIND_TEXT[event.kind]} className="inline-flex min-h-8 items-center">
               <KindIcon kind={event.kind} size={20} />
               <span className="sr-only">{COMPLETION_KIND_TEXT[event.kind]}</span>
            </span>
         ))}
         <span className="ml-1 text-supporting text-muted-foreground">
            {events.length}
            {window.goal_items ? ` of ${window.goal_items}` : ""} this week
         </span>
      </div>
   );
}

type SaveState = "idle" | "saving" | "saved" | "fail" | "conflict";

function browserTimezone(): string | null {
   try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
   } catch {
      return null;
   }
}

function GoalStepper({ label, value, maximum, onChange }: { label: string; value: number; maximum: number; onChange: (value: number) => void }) {
   return (
      <div className="flex items-center justify-between gap-3 border-t border-border py-2 first:border-t-0">
         <span className="text-[15px] font-semibold text-foreground">{label}</span>
         <span className="inline-flex items-center gap-1.5">
            <button
               type="button"
               aria-label={`Fewer, ${label.toLowerCase()}`}
               disabled={value === 0}
               onClick={() => onChange(Math.max(0, value - 1))}
               className="grid h-11 w-11 place-items-center rounded-full border-[1.5px] border-input text-foreground transition-micro hover:border-primary disabled:cursor-default disabled:opacity-40"
            >
               <Minus size={18} aria-hidden="true" />
            </button>
            <span className="min-w-16 text-center font-[family-name:Iowan_Old_Style,Palatino_Linotype,Palatino,Book_Antiqua,Georgia,serif] text-xl font-semibold">
               {value === 0 ? "None" : value}
               <span className="block font-sans text-[13px] font-normal text-muted-foreground">{value === 0 ? "\u00a0" : value === 1 ? "thing" : "things"}</span>
            </span>
            <button
               type="button"
               aria-label={`More, ${label.toLowerCase()}`}
               disabled={value >= maximum}
               onClick={() => onChange(Math.min(maximum, value + 1))}
               className="grid h-11 w-11 place-items-center rounded-full border-[1.5px] border-input text-foreground transition-micro hover:border-primary disabled:cursor-default disabled:opacity-40"
            >
               <Plus size={18} aria-hidden="true" />
            </button>
         </span>
      </div>
   );
}

function GoalEditor({ profile, repository, onRefresh, onClose }: { profile: PreparationProfile; repository: PreparationRepository; onRefresh: () => void; onClose: () => void }) {
   const [daily, setDaily] = useState(profile.daily_goal_items ?? (profile.version === 0 ? 2 : 0));
   const [weekly, setWeekly] = useState(profile.weekly_goal_items ?? 0);
   const [state, setState] = useState<SaveState>("idle");
   const headingRef = useRef<HTMLHeadingElement>(null);
   const onCloseRef = useRef(onClose);

   useEffect(() => {
      headingRef.current?.focus();
   }, []);

   useEffect(() => {
      onCloseRef.current = onClose;
   }, [onClose]);

   useEffect(() => {
      if (state !== "saved") return;
      const close = window.setTimeout(() => onCloseRef.current(), 700);
      return () => window.clearTimeout(close);
   }, [state]);

   function patchFor(version: number, storedTimezone: string | null): PreparationGoalPatch {
      const patch: PreparationGoalPatch = {
         daily_goal_items: daily === 0 ? null : daily,
         weekly_goal_items: weekly === 0 ? null : weekly,
         version,
      };
      if (version === 0 || storedTimezone === null) {
         const timezone = browserTimezone();
         if (timezone) patch.timezone = timezone;
      }
      return patch;
   }

   async function write(version = profile.version, storedTimezone = profile.timezone, force = false) {
      if (!force && state === "saving") return;
      setState("saving");
      try {
         await repository.updateProfile(patchFor(version, storedTimezone));
         setState("saved");
         onRefresh();
      } catch (error) {
         setState(error instanceof PreparationReadError && error.conflict ? "conflict" : "fail");
      }
   }

   async function loadLatestAndSaveMine() {
      setState("saving");
      try {
         const latest = await repository.readProfile();
         await write(latest.version, latest.timezone, true);
      } catch {
         setState("fail");
      }
   }

   return (
      <section
         aria-label="Your goal"
         onKeyDown={(event) => {
            if (event.key === "Escape" && state !== "saving") {
               event.stopPropagation();
               onClose();
            }
         }}
         className="mt-4 rounded-2xl border border-border bg-card p-5 shadow-sm"
      >
         <h2 ref={headingRef} tabIndex={-1} className="m-0 rounded-sm font-[family-name:Iowan_Old_Style,Palatino_Linotype,Palatino,Book_Antiqua,Georgia,serif] text-xl font-semibold focus:outline-2 focus:outline-ring">
            Your goal
         </h2>
         <div className="mt-2">
            <GoalStepper label="Each day" value={daily} maximum={20} onChange={setDaily} />
            <GoalStepper label="Each week" value={weekly} maximum={100} onChange={setWeekly} />
         </div>
         <CountsDisclosure />
         <div className="mt-3 flex flex-wrap items-center gap-3">
            <button
               type="button"
               aria-disabled={state === "saving"}
               onClick={() => void write()}
               className="inline-flex min-h-11 items-center rounded-lg bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-micro aria-disabled:cursor-progress aria-disabled:opacity-70"
            >
               {state === "saving" ? "Saving…" : state === "saved" ? "Saved" : "Save goal"}
            </button>
            <button
               type="button"
               aria-disabled={state === "saving"}
               onClick={() => {
                  if (state !== "saving") onClose();
               }}
               className="inline-flex min-h-11 items-center px-1 text-supporting font-semibold text-[var(--primary-text)] underline-offset-4 hover:underline aria-disabled:opacity-60"
            >
               Cancel
            </button>
         </div>
         {state === "fail" ? (
            <div role="alert" className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border-[1.5px] border-[#a0714a] bg-[#f0e2d0] px-3 py-2 text-[15px] dark:border-[#b08865] dark:bg-[#3a2b1f]">
               <span>
                  <b className="text-[#83502a] dark:text-[#d9ad84]">Didn&apos;t save.</b> Nothing is lost.
               </span>
               <button type="button" onClick={() => void write()} className="min-h-11 font-bold text-[#83502a] underline underline-offset-4 dark:text-[#d9ad84]">
                  Try again
               </button>
            </div>
         ) : null}
         {state === "conflict" ? (
            <div role="alert" className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border-[1.5px] border-[#a0714a] bg-[#f0e2d0] px-3 py-2 text-[15px] dark:border-[#b08865] dark:bg-[#3a2b1f]">
               <span>
                  <b className="text-[#83502a] dark:text-[#d9ad84]">Changed on another device.</b> Yours isn&apos;t saved yet.
               </span>
               <button type="button" onClick={() => void loadLatestAndSaveMine()} className="min-h-11 font-bold text-[#83502a] underline underline-offset-4 dark:text-[#d9ad84]">
                  Load latest and save mine
               </button>
            </div>
         ) : null}
      </section>
   );
}

export function GoalPanel({ profile, goals, repository, onRefresh }: { profile: PreparationProfile; goals: GoalProgress; repository: PreparationRepository; onRefresh: () => void }) {
   const [editing, setEditing] = useState(false);
   const openButton = useRef<HTMLButtonElement>(null);
   const restoreFocus = useRef(false);
   const hasGoal = profile.daily_goal_items !== null || profile.weekly_goal_items !== null;
   useEffect(() => {
      if (!editing && restoreFocus.current) {
         restoreFocus.current = false;
         openButton.current?.focus();
      }
   }, [editing]);
   function closeEditor() {
      restoreFocus.current = true;
      setEditing(false);
   }
   return (
      <>
         <section aria-labelledby="today-goal-heading" className="mt-5 rounded-2xl border border-border border-t-[3px] border-t-[#a0714a] bg-card p-4 shadow-sm sm:p-5 dark:border-t-[#b08865]">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
               <h2 id="today-goal-heading" className="m-0 font-[family-name:Iowan_Old_Style,Palatino_Linotype,Palatino,Book_Antiqua,Georgia,serif] text-xl font-semibold">
                  {goals.day.goal_items ? `${goals.day.completed_items} of ${goals.day.goal_items} today` : hasGoal ? `${goals.day.completed_items} today` : "No goal yet"}
               </h2>
               {!editing ? (
                  <button type="button" ref={openButton} onClick={() => setEditing(true)} className="inline-flex min-h-11 items-center px-1 text-supporting font-semibold text-[var(--primary-text)] underline-offset-4 hover:underline">
                     {hasGoal ? "Change goal" : "Set a goal"}
                  </button>
               ) : null}
            </div>
            <GoalStones window={goals.day} />
            <WeekRow window={goals.week} />
            <p className="mt-3 mb-0 text-xs leading-5 text-muted-foreground">Times use {goals.timezone}. Goals count completed units, not reading time or streaks.</p>
         </section>
         {editing ? <GoalEditor profile={profile} repository={repository} onRefresh={onRefresh} onClose={closeEditor} /> : null}
      </>
   );
}
