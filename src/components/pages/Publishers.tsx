import { useEffect } from "react";

import { NamedCountList } from "@/components/organisms/NamedCountList";
import { placeLink } from "@/lib/book-page";
import {
	useLibraryActions,
	useLibraryReady,
	usePublishers,
	usePublishersError,
	usePublishersLoading,
} from "@/stores/library/store";

const PUBLISHER_NOUN = ["publisher", "publishers"] as const;

export const Publishers = () => {
	// Loaded on first visit (clb_query_list_publishers), sorted by name with
	// book counts, and refreshed by the store after mutations.
	const publishers = usePublishers();
	const loading = usePublishersLoading();
	const error = usePublishersError();
	const { loadPublishers } = useLibraryActions();
	const libraryReady = useLibraryReady();

	// Waits for the library: on a cold start this page can mount before the
	// library opens, and the store's loader is a no-op until then.
	useEffect(() => {
		if (libraryReady && publishers === null && !loading && error === null)
			void loadPublishers();
	}, [libraryReady, publishers, loading, error, loadPublishers]);

	if (publishers === null) {
		return null;
	}

	return (
		<NamedCountList
			items={publishers}
			kind="publishers"
			noun={PUBLISHER_NOUN}
			toLink={(publisher) => placeLink({ kind: "publisher", id: publisher.id })}
		/>
	);
};
