import { useRef } from "react";

/**
 * Keeps the previous reference while a new value equals it by `same`, so a
 * caller passing a fresh but equivalent object doesn't invalidate memos
 * downstream.
 */
export const useStableValue = <TValue>(
	value: TValue,
	same: (previous: TValue, next: TValue) => boolean,
): TValue => {
	const stable = useRef(value);
	if (!same(stable.current, value)) stable.current = value;
	return stable.current;
};
