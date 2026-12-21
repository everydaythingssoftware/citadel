import { Button } from "@/components/ui";
import { EmptyLibrary, EmptyState } from "./EmptyState";

export interface BooksEmptyStateProps {
	emptyLibrary: boolean;
	/** The active search, trimmed; empty when nothing is typed. */
	query: string;
	emptyManualShelf: boolean;
	shelfActions: boolean;
	/** Why filters hide every book: the final no-match state's hint. */
	hiddenHint: string;
	onClearSearch: () => void;
	onAddFilter: () => void;
	/** An empty shelf's other way to fill it: Add source…, when a source is usable. */
	sourceAction?: { label: string; onChoose: () => void };
	onClearFilters: () => void;
}

/**
 * The books page's empty and no-match states: an empty library, a search
 * with no result, an empty manual shelf, a shelf's rules matching nothing,
 * or filters hiding every book.
 */
export const BooksEmptyState = ({
	emptyLibrary,
	query,
	emptyManualShelf,
	shelfActions,
	hiddenHint,
	onClearSearch,
	onAddFilter,
	sourceAction,
	onClearFilters,
}: BooksEmptyStateProps) => {
	if (emptyLibrary) return <EmptyLibrary />;
	if (query.length > 0)
		return (
			<EmptyState
				art="search"
				title={`No books match “${query}”`}
				description="Search looks at titles and authors. Check the spelling, or try fewer words."
			>
				<Button variant="default" onClick={onClearSearch}>
					Clear search
				</Button>
			</EmptyState>
		);
	if (emptyManualShelf)
		return (
			<EmptyState
				art="shelf"
				serif
				title="No books on this shelf yet"
				description={
					sourceAction === undefined
						? "Add a filter, or drag books here from All Books."
						: "Add a filter or a source, or drag books here from All Books."
				}
			>
				<Button variant="default" onClick={onAddFilter}>
					Add filter
				</Button>
				{sourceAction !== undefined && (
					<Button variant="default" onClick={sourceAction.onChoose}>
						{sourceAction.label}
					</Button>
				)}
			</EmptyState>
		);
	if (shelfActions)
		return (
			<EmptyState
				art="search"
				serif
				title="No books match"
				description="No book matches the shelf’s rules."
			/>
		);
	return (
		<EmptyState
			art="search"
			serif
			title="No books match"
			description={hiddenHint}
		>
			{/* Stays where it is: clearing filters shouldn't leave the
			    author or series too. */}
			<Button variant="default" onClick={onClearFilters}>
				Clear filters
			</Button>
		</EmptyState>
	);
};
