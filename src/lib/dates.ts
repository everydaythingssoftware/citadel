const SHORT_DATE = new Intl.DateTimeFormat(undefined, {
	day: "numeric",
	month: "short",
	year: "numeric",
});

/** "12 Mar 2025", in the reader's locale. */
export const formatShortDate = (date: Date): string => SHORT_DATE.format(date);

const LONG_DATE = new Intl.DateTimeFormat(undefined, { dateStyle: "long" });
const LONG_DATE_THIS_YEAR = new Intl.DateTimeFormat(undefined, {
	month: "long",
	day: "numeric",
});

/** "October 12" this year, "October 12, 2025" otherwise, in the reader's locale. */
export const formatLongDate = (date: Date, now: Date = new Date()): string =>
	(date.getFullYear() === now.getFullYear()
		? LONG_DATE_THIS_YEAR
		: LONG_DATE
	).format(date);

const BARE_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * A stored date as a short date: an ISO time, or a bare "2025-03-12",
 * which is that calendar day rather than midnight UTC. Null when missing
 * or unreadable.
 */
export const formatStoredDate = (
	text: string | null | undefined,
): string | null => {
	if (!text) return null;
	const day = BARE_DAY.exec(text);
	const date = day
		? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3]))
		: new Date(text);
	return Number.isNaN(date.getTime()) ? null : formatShortDate(date);
};
