import { useEffect, useRef, useState } from "react";
import {
	createShowDelay,
	type ShowDelay,
	type ShowDelayTimings,
} from "@/lib/show-delay";

/**
 * Whether something `wanted` shows: after `delayMs` the first time, then at
 * once while it was hidden less than `warmMs` ago. See `createShowDelay`.
 */
export const useShowDelay = (
	wanted: boolean,
	{ delayMs, warmMs }: ShowDelayTimings,
): boolean => {
	const [shown, setShown] = useState(false);
	const delay = useRef<ShowDelay | null>(null);
	const wantedNow = useRef(wanted);
	wantedNow.current = wanted;

	useEffect(() => {
		const created = createShowDelay({ delayMs, warmMs }, setShown);
		delay.current = created;
		if (wantedNow.current) created.want();
		return () => {
			created.dispose();
			delay.current = null;
			setShown(false);
		};
	}, [delayMs, warmMs]);

	useEffect(() => {
		if (wanted) delay.current?.want();
		else delay.current?.release();
	}, [wanted]);

	return wanted && shown;
};
