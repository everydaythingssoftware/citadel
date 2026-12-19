import { describe, expect, it } from "vitest";
import { createSaveGate, shelfEditActions } from "@/lib/save-gate";

const deferred = () => {
	let resolve: () => void = () => {};
	let reject: (error: Error) => void = () => {};
	const promise = new Promise<void>((yes, no) => {
		resolve = yes;
		reject = no;
	});
	return { promise, resolve, reject };
};

describe("createSaveGate", () => {
	it("runs one save at a time and reports when it starts and settles", async () => {
		const changes: boolean[] = [];
		const gate = createSaveGate((saving) => changes.push(saving));
		const first = deferred();
		let runs = 0;
		expect(
			gate.run(() => {
				runs += 1;
				return first.promise;
			}),
		).toBe(true);
		expect(gate.saving).toBe(true);
		expect(
			gate.run(async () => {
				runs += 1;
			}),
		).toBe(false);
		expect(runs).toBe(1);
		first.resolve();
		await first.promise;
		await Promise.resolve();
		expect(gate.saving).toBe(false);
		expect(changes).toEqual([true, false]);
		expect(gate.run(async () => {})).toBe(true);
	});

	it("settles after a failed save so Save can be tried again", async () => {
		const gate = createSaveGate(() => {});
		const failing = deferred();
		gate.run(() => failing.promise);
		failing.reject(new Error("offline"));
		await failing.promise.catch(() => {});
		await Promise.resolve();
		expect(gate.saving).toBe(false);
	});
});

describe("shelfEditActions", () => {
	it("offers Done until something changes, then Save and Revert", () => {
		expect(shelfEditActions(false, false)).toEqual({
			revertDisabled: true,
			primary: "done",
			saveLabel: "Save",
			busy: false,
		});
		expect(shelfEditActions(true, false)).toEqual({
			revertDisabled: false,
			primary: "save",
			saveLabel: "Save",
			busy: false,
		});
	});

	it("says Saving… and holds Revert while a save runs", () => {
		expect(shelfEditActions(true, true)).toEqual({
			revertDisabled: true,
			primary: "save",
			saveLabel: "Saving…",
			busy: true,
		});
		expect(shelfEditActions(false, true, "Update shelf").primary).toBe("save");
		expect(shelfEditActions(false, false, "Update shelf").saveLabel).toBe(
			"Update shelf",
		);
	});
});
