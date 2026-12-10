import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import type { Chapter, Course } from "@/lib/courses";
import { completionKey, useChapterCompletion, useCourseCompletions } from "./use-course-completion";

const chapter = (id: string): Chapter => ({
    id,
    title: id,
    slug: id,
    courseId: "course",
    section: "Section",
    order: 1,
    isPremium: false,
    estimatedReadTime: 1,
});

const course: Course = {
    id: "course",
    title: "Course",
    slug: "course",
    description: "",
    icon: "book",
    chapterCount: 2,
    chapters: [chapter("one"), chapter("two")],
};

const completionEvent = () => new CustomEvent("chapterCompleted", { detail: { courseId: course.id } });

beforeEach(() => localStorage.clear());

describe("legacy course completion hooks", () => {
    it("reads one chapter completion flag and follows completion events", () => {
        localStorage.setItem(completionKey(course.id, "one"), "true");
        const { result } = renderHook(() => useChapterCompletion(course.id, "one"));
        expect(result.current).toBe(true);

        act(() => {
            localStorage.setItem(completionKey(course.id, "one"), "false");
            window.dispatchEvent(completionEvent());
        });
        expect(result.current).toBe(false);
    });

    it("reads the course completion set and follows completion events", () => {
        localStorage.setItem(completionKey(course.id, "two"), "true");
        const { result } = renderHook(() => useCourseCompletions(course));
        expect([...result.current]).toEqual(["two"]);

        act(() => {
            localStorage.setItem(completionKey(course.id, "one"), "true");
            window.dispatchEvent(completionEvent());
        });
        expect([...result.current].sort()).toEqual(["one", "two"]);
    });
});
