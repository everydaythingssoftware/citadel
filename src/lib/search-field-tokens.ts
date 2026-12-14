/**
 * The token Backspace removes from an empty search field: the last one
 * that can be removed. A fixed token is skipped, never removed.
 */
export const lastRemovableToken = <TToken extends { onRemove?: () => void }>(
	tokens: readonly TToken[],
): (TToken & { onRemove: () => void }) | undefined =>
	[...tokens]
		.reverse()
		.find(
			(token): token is TToken & { onRemove: () => void } =>
				token.onRemove !== undefined,
		);
