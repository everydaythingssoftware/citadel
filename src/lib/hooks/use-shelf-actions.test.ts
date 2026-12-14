import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	show: vi.fn(),
	deleteSmartShelf: vi.fn(async (_id: string) => {}),
}));

vi.mock("@/components/ui", () => ({ toast: { show: mocks.show } }));
vi.mock("@/stores/settings/actions", () => ({
	createSmartShelf: vi.fn(),
	deleteSmartShelf: mocks.deleteSmartShelf,
	renameSmartShelf: vi.fn(),
}));
vi.mock("@tanstack/react-router", () => ({
	useNavigate: vi.fn(),
	useRouter: vi.fn(),
	useRouterState: vi.fn(),
}));

import type { SmartShelf } from "@/lib/platform/settings/types";
import { deleteShelf, type ShelfPageExit } from "./use-shelf-actions";

const SHELF: SmartShelf = {
	id: "shelf-1",
	name: "Reading",
	filter: { query: "", sortOrder: "authorAz", hideRead: true },
};

/** A window showing the page of the shelf with this id, or another page. */
const windowShowing = (shelfId: string | null) => {
	const page = {
		isShowing: vi.fn((shelf: SmartShelf) => shelf.id === shelfId),
		leave: vi.fn(),
	} satisfies ShelfPageExit;
	return page;
};

beforeEach(() => {
	vi.clearAllMocks();
	mocks.deleteSmartShelf.mockImplementation(async () => {});
});

describe("deleteShelf", () => {
	it("deletes the shelf and leaves the window alone when another page shows", async () => {
		const page = windowShowing("other");
		await deleteShelf(SHELF, page);
		expect(mocks.deleteSmartShelf).toHaveBeenCalledWith("shelf-1");
		expect(page.leave).not.toHaveBeenCalled();
	});

	it("goes to All Books when the deleted shelf's page was showing", async () => {
		const page = windowShowing("shelf-1");
		await deleteShelf(SHELF, page);
		expect(page.leave).toHaveBeenCalledOnce();
	});

	it("asks what is showing only once the shelf is gone", async () => {
		const page = windowShowing("shelf-1");
		mocks.deleteSmartShelf.mockImplementation(async () => {
			expect(page.isShowing).not.toHaveBeenCalled();
		});
		await deleteShelf(SHELF, page);
		expect(page.isShowing).toHaveBeenCalledOnce();
	});

	it("says what went wrong and stays on the page when deleting fails", async () => {
		const page = windowShowing("shelf-1");
		mocks.deleteSmartShelf.mockImplementation(async () => {
			throw new Error("Disk full");
		});
		await deleteShelf(SHELF, page);
		expect(mocks.show).toHaveBeenCalledWith({
			title: "Couldn’t delete “Reading”",
			message: "Disk full",
		});
		expect(page.leave).not.toHaveBeenCalled();
	});
});
