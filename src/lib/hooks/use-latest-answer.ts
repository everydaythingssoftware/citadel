import { useEffect, useMemo, useRef, useState } from "react";
import { latestOnly } from "@/lib/filter-values";

export interface Answer<TValue> {
	/** The key the answer is for: the current one, or an earlier one. */
	key: string;
	value: TValue;
}

/**
 * Loads what `key` stands for, `delayMs` after it last changed (none: no
 * load). The last answer stays until the next arrives, so a list never
 * blanks while it refreshes, and an answer to an older key that lands
 * after a newer one started is dropped.
 */
export const useLatestAnswer = <TValue>(
	key: string | null,
	load: () => Promise<TValue>,
	delayMs = 0,
): Answer<TValue> | null => {
	const [answer, setAnswer] = useState<Answer<TValue> | null>(null);
	const loadRef = useRef(load);
	loadRef.current = load;
	const latest = useMemo(
		() =>
			latestOnly((forKey: string) =>
				loadRef.current().then((value) => ({ key: forKey, value })),
			),
		[],
	);
	useEffect(() => {
		if (key === null) return;
		const timer = setTimeout(() => {
			latest(key)
				.then((result) => {
					if (result.isSome) setAnswer(result.value);
				})
				.catch((error: unknown) => {
					console.error("Failed to list filter values", error);
				});
		}, delayMs);
		return () => clearTimeout(timer);
	}, [key, delayMs, latest]);
	return answer;
};
