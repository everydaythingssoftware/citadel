import { useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Option } from "@/lib/option";
import {
	CLEAN_QUERY_FIELD,
	carryQuery,
	leaveQuery,
	QUERY_DEBOUNCE_MS,
	type QueryField,
	queryArrived,
	queryFieldText,
	settleQuery,
	typeQuery,
	unwrittenQuery,
} from "@/lib/query-field";

interface UseQueryFieldOptions {
	/** The query text currently reflected in the URL. */
	urlQuery: string;
	/** Writes settled text back to the URL (replaces the current history entry). */
	onSettle: (text: string) => void;
	/** True while the caller itself is performing a navigation. */
	isSelfNavigating: () => boolean;
	/** Monotonic counter that drops unwritten text when incremented (e.g. All Books reset). */
	resetToken: number;
}

export interface QueryFieldController {
	/** Text to render in the input: ahead of `urlQuery` while typing. */
	text: string;
	/** Typing: updates immediately and calls `onSettle` after the debounce pause. */
	setText: (text: string) => void;
	/** Clears the text immediately and settles. */
	clear: () => void;
	/** Any typed text not yet written to the URL. */
	unwritten: () => Option<string>;
	/** Stops the debounce timer and carries typed text into a caller-driven navigation. */
	carry: () => void;
	/** Stops the debounce timer and drops any unwritten text. */
	drop: () => void;
}

/**
 * Imperative shell around `src/lib/query-field.ts`: owns the 200 ms debounce
 * timer, cancels pending writes when the router moves elsewhere, and drops
 * unwritten text on an explicit reset.
 */
export const useQueryField = ({
	urlQuery,
	onSettle,
	isSelfNavigating,
	resetToken,
}: UseQueryFieldOptions): QueryFieldController => {
	const router = useRouter();
	const [field, setFieldState] = useState<QueryField>(CLEAN_QUERY_FIELD);
	const fieldRef = useRef(field);
	const timerRef = useRef<number | undefined>(undefined);
	const latestRef = useRef({ urlQuery, onSettle, isSelfNavigating });
	latestRef.current = { urlQuery, onSettle, isSelfNavigating };

	const setField = useCallback((next: QueryField) => {
		fieldRef.current = next;
		setFieldState(next);
	}, []);

	const stopTimer = useCallback(() => {
		window.clearTimeout(timerRef.current);
		timerRef.current = undefined;
	}, []);

	const settle = () => {
		stopTimer();
		const settled = settleQuery(fieldRef.current, latestRef.current.urlQuery);
		setField(settled.field);
		if (settled.write.isSome) latestRef.current.onSettle(settled.write.value);
	};

	const drop = useCallback(() => {
		stopTimer();
		setField(leaveQuery());
	}, [stopTimer, setField]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: urlQuery is the trigger — written text has arrived in the URL, or something else replaced it.
	useEffect(() => {
		setField(queryArrived(fieldRef.current));
	}, [urlQuery, setField]);

	useEffect(
		() =>
			router.history.subscribe(() => {
				if (latestRef.current.isSelfNavigating()) return;
				drop();
			}),
		[router, drop],
	);

	const seenResetRef = useRef(resetToken);
	useEffect(() => {
		if (seenResetRef.current === resetToken) return;
		seenResetRef.current = resetToken;
		drop();
	}, [resetToken, drop]);

	useEffect(() => stopTimer, [stopTimer]);

	return {
		text: queryFieldText(field, urlQuery),
		setText: (text) => {
			setField(typeQuery(text));
			stopTimer();
			timerRef.current = window.setTimeout(settle, QUERY_DEBOUNCE_MS);
		},
		clear: () => {
			setField(typeQuery(""));
			settle();
		},
		unwritten: () => unwrittenQuery(fieldRef.current),
		carry: () => {
			stopTimer();
			setField(carryQuery(fieldRef.current, latestRef.current.urlQuery));
		},
		drop,
	};
};
