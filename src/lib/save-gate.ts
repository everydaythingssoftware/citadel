/**
 * One save at a time: while a save runs, another does nothing, and the
 * listener hears when saving starts and settles, so Save and Revert can wait.
 */
export interface SaveGate {
	readonly saving: boolean;
	/** Runs `work` unless a save is under way; says whether it ran. */
	run: (work: () => Promise<void>) => boolean;
}

export const createSaveGate = (
	onChange: (saving: boolean) => void,
): SaveGate => {
	let saving = false;
	return {
		get saving() {
			return saving;
		},
		run: (work) => {
			if (saving) return false;
			saving = true;
			onChange(true);
			const settle = () => {
				saving = false;
				onChange(false);
			};
			work().then(settle, settle);
			return true;
		},
	};
};

/** What the edit-mode bar offers: Revert, and Save (or Done when unchanged). */
export interface ShelfEditActions {
	revertDisabled: boolean;
	/** Save while there is something to save or a save is running; else Done. */
	primary: "save" | "done";
	saveLabel: string;
	busy: boolean;
}

export const shelfEditActions = (
	canRevert: boolean,
	saving: boolean,
	label = "Save",
): ShelfEditActions => ({
	revertDisabled: !canRevert || saving,
	primary: canRevert || saving ? "save" : "done",
	saveLabel: saving ? "Saving…" : label,
	busy: saving,
});
