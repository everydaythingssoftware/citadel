import { useEffect, useState } from "react";

export interface Presence {
	/** Drawn: shown, or still on its way out. */
	mounted: boolean;
	/** On its way out: its exit plays until `onExited`. */
	leaving: boolean;
	/** Its exit animation ended: it goes. */
	onExited: () => void;
}

/**
 * Keeps something drawn while its exit plays, so it can leave the way it
 * came. Showing it again mid-exit turns it back at once.
 */
export const usePresence = (shown: boolean): Presence => {
	const [mounted, setMounted] = useState(shown);
	useEffect(() => {
		if (shown) setMounted(true);
	}, [shown]);
	return {
		mounted: shown || mounted,
		leaving: !shown && mounted,
		onExited: () => {
			if (!shown) setMounted(false);
		},
	};
};
