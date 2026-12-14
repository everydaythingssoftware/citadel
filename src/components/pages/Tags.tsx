import { useEffect } from "react";

import { NamedCountList } from "@/components/organisms/NamedCountList";
import { placeLink } from "@/lib/book-page";
import {
	useLibraryActions,
	useLibraryReady,
	useTags,
	useTagsError,
	useTagsLoading,
} from "@/stores/library/store";

const TAG_NOUN = ["tag", "tags"] as const;

export const Tags = () => {
	// Loaded on first visit (clb_query_list_tags), sorted by name
	// with book counts, and refreshed by the store after mutations.
	const tags = useTags();
	const loading = useTagsLoading();
	const error = useTagsError();
	const { loadTags } = useLibraryActions();
	const libraryReady = useLibraryReady();

	// Waits for the library: on a cold start this page can mount before the
	// library opens, and the store's loader is a no-op until then.
	useEffect(() => {
		if (libraryReady && tags === null && !loading && error === null)
			void loadTags();
	}, [libraryReady, tags, loading, error, loadTags]);

	if (tags === null) {
		return null;
	}

	return (
		<NamedCountList
			items={tags}
			kind="tags"
			noun={TAG_NOUN}
			toLink={(tag) => placeLink({ kind: "tag", id: tag.id })}
		/>
	);
};
