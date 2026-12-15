import {
	Button,
	ComboBox,
	FormField,
	Select,
	Sheet,
	TagsInput,
	TextInput,
} from "@/components/ui";
import { CLEAR, KEEP } from "@/lib/bulk-edit";
import type { BulkEditModel } from "@/lib/hooks/use-bulk-edit";
import { KNOWN_LANGUAGE_NAMES, codeForLanguageName } from "@/lib/languages";
import styles from "./BulkEditDialog.module.css";

const SET = "set";

const LANGUAGE_OPTIONS = [
	{ value: KEEP, label: "Keep each book’s language", pinned: true },
	{ value: CLEAR, label: "No language", pinned: true },
	...KNOWN_LANGUAGE_NAMES.map((name) => ({
		value: codeForLanguageName(name),
		label: name,
	})),
];

const SERIES_OPTIONS = [
	{ value: KEEP, label: "Keep each book’s series" },
	{ value: SET, label: "Set series…" },
	{ value: CLEAR, label: "Remove from series" },
];

/**
 * Edit… for many books: tags to add, tags to remove (of those the books
 * have), and a series and a language for all of them. Each field starts as "keep", so only what is
 * touched changes; Apply names how many books it changes.
 */
export const BulkEditDialog = ({ model }: { model: BulkEditModel }) => {
	const { edit, setEdit } = model;
	const seriesMode = typeof edit.series === "object" ? SET : edit.series;
	const languageValue =
		typeof edit.language === "object" ? edit.language.code : edit.language;
	return (
		<Sheet
			open={model.open}
			onOpenChange={(open) => {
				if (!open) model.close();
			}}
			title={model.title}
			width={440}
		>
			<form
				className={styles.form}
				onSubmit={(event) => {
					event.preventDefault();
					if (model.canApply) void model.apply();
				}}
			>
				<FormField label="Add tags">
					<TagsInput
						value={edit.addTags}
						onChange={(addTags) => setEdit({ ...edit, addTags })}
						suggestions={model.tagSuggestions}
						placeholder="Tags to add"
						aria-label="Add tags"
					/>
				</FormField>
				{model.bookTags.length > 0 && (
					<FormField label="Remove tags">
						<TagsInput
							value={edit.removeTags}
							onChange={(removeTags) => setEdit({ ...edit, removeTags })}
							suggestions={model.bookTags}
							browse
							placeholder="Tags to remove"
							aria-label="Remove tags"
						/>
					</FormField>
				)}
				<FormField label="Series">
					<Select
						className={styles.fit}
						value={seriesMode}
						options={SERIES_OPTIONS}
						aria-label="Series"
						onChange={(value) =>
							setEdit({
								...edit,
								series:
									value === SET ? { name: "" } : value === CLEAR ? CLEAR : KEEP,
							})
						}
					/>
				</FormField>
				{typeof edit.series === "object" && (
					<TextInput
						className={styles.revealed}
						aria-label="Series name"
						placeholder="Series name"
						autoFocus
						value={edit.series.name}
						onChange={(event) =>
							setEdit({ ...edit, series: { name: event.currentTarget.value } })
						}
					/>
				)}
				<FormField label="Language">
					<ComboBox
						value={languageValue}
						options={LANGUAGE_OPTIONS}
						aria-label="Language"
						className={styles.language}
						onChange={(value) =>
							setEdit({
								...edit,
								language:
									value === KEEP
										? KEEP
										: value === CLEAR
											? CLEAR
											: { code: value },
							})
						}
					/>
				</FormField>
				{model.error !== null && (
					<p className={styles.error} role="alert">
						{model.error}
					</p>
				)}
				<div className={styles.actions}>
					<Button variant="default" onClick={model.close}>
						Cancel
					</Button>
					<Button type="submit" variant="primary" disabled={!model.canApply}>
						{model.applyLabel}
					</Button>
				</div>
			</form>
		</Sheet>
	);
};
