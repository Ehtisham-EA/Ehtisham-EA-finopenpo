"use client";

import { useEffect, useRef } from "react";

/**
 * Detects hardware barcode scanners in "keyboard wedge" mode: a scanner types
 * the code as a very fast burst of keystrokes followed by Enter, much faster
 * than a person can type. Bursts are reported through onScan; normal typing
 * is left alone. Scans typed into a text field are also reported (and the
 * field's own Enter handling still runs), so a focused search box works too.
 */
export function useBarcodeScanner(
	onScan: (code: string) => void,
	options: { enabled?: boolean; minLength?: number; maxGapMs?: number } = {},
) {
	const { enabled = true, minLength = 4, maxGapMs = 40 } = options;
	const buffer = useRef("");
	const last = useRef(0);
	const handler = useRef(onScan);
	handler.current = onScan;

	useEffect(() => {
		if (!enabled) return;
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.ctrlKey || e.metaKey || e.altKey) return;
			const now = performance.now();
			const gap = now - last.current;
			last.current = now;

			if (e.key === "Enter") {
				const code = buffer.current;
				buffer.current = "";
				if (code.length >= minLength) {
					const target = e.target as HTMLElement | null;
					const inField = target?.tagName === "INPUT" || target?.tagName === "TEXTAREA";
					if (!inField) e.preventDefault();
					if (inField && target instanceof HTMLInputElement) {
						// remove the scanned characters the scanner typed into the field
						const v = target.value;
						if (v.endsWith(code)) {
							const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
							setter?.call(target, v.slice(0, -code.length));
							target.dispatchEvent(new Event("input", { bubbles: true }));
						}
					}
					handler.current(code);
				}
				return;
			}
			if (e.key.length !== 1) return;
			// A slow keystroke starts a new candidate; fast ones extend the burst.
			buffer.current = gap > maxGapMs ? e.key : buffer.current + e.key;
		};
		window.addEventListener("keydown", onKeyDown, true);
		return () => window.removeEventListener("keydown", onKeyDown, true);
	}, [enabled, minLength, maxGapMs]);
}
