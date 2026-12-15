import { describe, expect, it, vi } from "vitest";
import { createDragImageCache, dragImageKey } from "./drag-image-cache";

const request = (covers: string[], count = covers.length) => ({
	covers,
	count,
	width: 75,
	scale: 2,
});

describe("drag image cache", () => {
	it("makes an image once for the press and the drag that follows", async () => {
		const make = vi.fn(async () => "png");
		const image = createDragImageCache(make);
		const pressed = image(request(["a.jpg"]));
		const dragged = image(request(["a.jpg"]));
		expect(pressed).toBe(dragged);
		expect(await dragged).toBe("png");
		expect(make).toHaveBeenCalledTimes(1);
	});

	it("draws afresh when the selection changes", () => {
		const make = vi.fn(async () => "png");
		const image = createDragImageCache(make);
		image(request(["a.jpg"]));
		image(request(["a.jpg", "b.jpg"]));
		image(request(["a.jpg", "b.jpg"], 5));
		expect(make).toHaveBeenCalledTimes(3);
	});

	it("keeps the last few and asks again after a failure", async () => {
		let fail = true;
		const make = vi.fn(async () => {
			if (fail) throw new Error("unreadable");
			return "png";
		});
		const image = createDragImageCache(make, 2);
		await expect(image(request(["a.jpg"]))).rejects.toThrow();
		fail = false;
		expect(await image(request(["a.jpg"]))).toBe("png");
		image(request(["b.jpg"]));
		image(request(["c.jpg"]));
		image(request(["a.jpg"]));
		expect(make).toHaveBeenCalledTimes(5);
	});

	it("rounds the width to whole pixels", () => {
		expect(dragImageKey({ ...request(["a"]), width: 74.6 })).toBe(
			dragImageKey(request(["a"])),
		);
	});
});
