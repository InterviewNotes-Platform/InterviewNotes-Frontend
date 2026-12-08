"use client";

import { useMemo, useSyncExternalStore } from "react";
import type { Course } from "@/lib/courses";

const EMPTY_COMPLETIONS: ReadonlySet<string> = new Set();

export const completionKey = (courseId: string, chapterId: string) => `completed_${courseId}_${chapterId}`;

function subscribeCompletions(onChange: () => void) {
    window.addEventListener("chapterCompleted", onChange);
    return () => window.removeEventListener("chapterCompleted", onChange);
}

/** One legacy course chapter's completion flag, read from localStorage after hydration. */
export function useChapterCompletion(courseId: string, chapterId: string) {
    return useSyncExternalStore(
        subscribeCompletions,
        () => localStorage.getItem(completionKey(courseId, chapterId)) === "true",
        () => false,
    );
}

/** The completed chapter ids of one legacy course, kept in sync through the course completion event. */
export function useCourseCompletions(course: Course): ReadonlySet<string> {
    const signature = useSyncExternalStore(
        subscribeCompletions,
        () => course.chapters.map((chapter) => (localStorage.getItem(completionKey(course.id, chapter.id)) === "true" ? "1" : "0")).join(""),
        () => "",
    );
    return useMemo(() => {
        if (!signature) return EMPTY_COMPLETIONS;
        return new Set(course.chapters.filter((_, index) => signature[index] === "1").map((chapter) => chapter.id));
    }, [course, signature]);
}
