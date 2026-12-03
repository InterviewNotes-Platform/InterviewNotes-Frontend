import { useEffect, useState } from "react";

export type Settled<T> = { settled: true; value: T } | { settled: false };

const isThenable = <T>(value: T | PromiseLike<T>): value is PromiseLike<T> => typeof (value as PromiseLike<T> | null)?.then === "function";

/**
 * What a value streamed from the server settles to. Deliberately not `use()` under Suspense: React holds a revealed Suspense
 * boundary back for up to 300 ms, which measured as +290 ms on opening a new answer.
 * The promise must not reject (map failures with `.catch` before passing it): a rejected one never settles.
 */
export function useSettled<T>(value: T | PromiseLike<T>): Settled<T> {
    const [done, setDone] = useState<{ from: PromiseLike<T>; value: T } | null>(null);
    useEffect(() => {
        if (!isThenable(value)) return;
        let live = true;
        value.then((settled) => live && setDone({ from: value, value: settled }));
        return () => {
            live = false;
        };
    }, [value]);
    if (!isThenable(value)) return { settled: true, value };
    return done && done.from === value ? { settled: true, value: done.value } : { settled: false };
}
