import { create } from "zustand";

const DISPLAY_KEY = "citadel.bookDisplay";

export interface BookDisplay {
	/** Each cover with its title and author under it. */
	showCaptions: boolean;
	/** Books you've read faded, as Letterboxd fades films you've watched. */
	fadeRead: boolean;
}

const DEFAULTS: BookDisplay = { showCaptions: true, fadeRead: false };

const load = (): BookDisplay => {
	try {
		const parsed = JSON.parse(
			window.localStorage.getItem(DISPLAY_KEY) ?? "{}",
		) as Partial<Record<keyof BookDisplay, unknown>>;
		return {
			showCaptions:
				typeof parsed.showCaptions === "boolean"
					? parsed.showCaptions
					: DEFAULTS.showCaptions,
			fadeRead:
				typeof parsed.fadeRead === "boolean"
					? parsed.fadeRead
					: DEFAULTS.fadeRead,
		};
	} catch {
		return DEFAULTS;
	}
};

interface BookDisplayState extends BookDisplay {
	toggle: (key: keyof BookDisplay) => void;
}

/** How the library shows its books: view options kept on this computer. */
export const useBookDisplay = create<BookDisplayState>((set, get) => ({
	...(typeof window === "undefined" ? DEFAULTS : load()),
	toggle: (key) => {
		set({ [key]: !get()[key] });
		const { showCaptions, fadeRead } = get();
		try {
			window.localStorage.setItem(
				DISPLAY_KEY,
				JSON.stringify({ showCaptions, fadeRead }),
			);
		} catch {
			// Not kept; it still applies until the app closes.
		}
	},
}));
