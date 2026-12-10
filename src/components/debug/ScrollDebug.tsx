import type { CSSProperties } from "react";
import { useEffect, useState } from "react";

// TEMPORARY: a readout of the title fold, to find where a toolbar title
// rests part-shown. Ctrl+Alt+Shift+D shows or hides it. Remove once found.

const FLAG = "citadel.debugScroll";
export const SETTLE_EVENT = "ctd-debug-settle";

interface LogEntry {
	at: number;
	text: string;
}

const describe = (element: Element): string => {
	const named =
		element.getAttribute("aria-label") ??
		element.className.toString().split(" ")[0]?.replace(/_.*$/, "") ??
		"";
	return `${element.tagName.toLowerCase()}${named === "" ? "" : `.${named}`}`;
};

const inline = (element: HTMLElement, name: string): string =>
	element.style.getPropertyValue(name) || "—";

const snapshot = (): string[] => {
	const lines: string[] = [];
	const doc = document.scrollingElement;
	lines.push(
		`window scrollY ${Math.round(window.scrollY)} doc ${doc?.scrollTop ?? "—"}`,
	);
	for (const region of document.querySelectorAll<HTMLElement>(
		"[data-collapses-header]",
	)) {
		const max = region.scrollHeight - region.clientHeight;
		lines.push(
			`region ${describe(region)} top ${region.scrollTop.toFixed(1)} / ${max}`,
		);
	}
	for (const header of document.querySelectorAll<HTMLElement>(
		'[style*="--ctd-title-fold"]',
	)) {
		lines.push(
			`header fold ${inline(header, "--ctd-title-fold")} height ${inline(header, "--ctd-title-height")} room ${inline(header, "--ctd-title-room")} collapsed ${header.dataset.collapsed ?? "no"}`,
		);
	}
	const titles = document.querySelectorAll<HTMLElement>(
		'[style*="--ctd-scroll-progress"]',
	);
	lines.push(`toolbar titles ${titles.length}`);
	for (const title of titles) {
		const style = getComputedStyle(title);
		lines.push(
			`  "${title.textContent?.slice(0, 24) ?? ""}" progress ${inline(title, "--ctd-scroll-progress")} opacity ${style.opacity} transform ${style.transform} vis ${style.visibility}`,
		);
	}
	return lines;
};

const panel: CSSProperties = {
	position: "fixed",
	left: 8,
	bottom: 8,
	zIndex: 100000,
	maxWidth: 520,
	padding: 8,
	borderRadius: 6,
	background: "rgba(0, 0, 0, 0.82)",
	color: "#9f9",
	font: "var(--ctd-text-caption-2) / var(--ctd-leading-caption-2) ui-monospace, monospace",
	whiteSpace: "pre-wrap",
	pointerEvents: "auto",
};

export const ScrollDebug = () => {
	const [on, setOn] = useState(() => localStorage.getItem(FLAG) === "1");
	const [lines, setLines] = useState<string[]>([]);
	const [log, setLog] = useState<LogEntry[]>([]);

	useEffect(() => {
		const toggle = (event: KeyboardEvent) => {
			if (
				event.ctrlKey &&
				event.altKey &&
				event.shiftKey &&
				event.code === "KeyD"
			) {
				event.preventDefault();
				setOn((was) => {
					localStorage.setItem(FLAG, was ? "0" : "1");
					return !was;
				});
			}
		};
		window.addEventListener("keydown", toggle);
		return () => window.removeEventListener("keydown", toggle);
	}, []);

	useEffect(() => {
		if (!on) return;
		const start = performance.now();
		const add = (text: string) =>
			setLog((was) =>
				[...was, { at: performance.now() - start, text }].slice(-10),
			);
		let lastScroll = 0;
		const onScroll = (event: Event) => {
			const now = performance.now();
			if (now - lastScroll < 120) return;
			lastScroll = now;
			const target = event.target;
			add(
				target instanceof HTMLElement
					? `scroll ${describe(target)} ${target.scrollTop.toFixed(1)}`
					: "scroll document",
			);
		};
		const onSettle = (event: Event) =>
			add(`settle ${JSON.stringify((event as CustomEvent).detail)}`);
		document.addEventListener("scroll", onScroll, {
			capture: true,
			passive: true,
		});
		window.addEventListener(SETTLE_EVENT, onSettle);
		let frame = 0;
		const tick = () => {
			setLines(snapshot());
			frame = requestAnimationFrame(tick);
		};
		tick();
		return () => {
			cancelAnimationFrame(frame);
			document.removeEventListener("scroll", onScroll, { capture: true });
			window.removeEventListener(SETTLE_EVENT, onSettle);
		};
	}, [on]);

	if (!on) return null;
	const text = [
		...lines,
		"— events —",
		...log.map((entry) => `${(entry.at / 1000).toFixed(2)}s ${entry.text}`),
	].join("\n");
	return (
		<div style={panel}>
			<button
				type="button"
				style={{ float: "right" }}
				onClick={() => void navigator.clipboard.writeText(text)}
			>
				Copy
			</button>
			{text}
		</div>
	);
};
