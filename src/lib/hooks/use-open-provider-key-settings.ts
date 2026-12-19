import { useNavigate } from "@tanstack/react-router";
import { useCallback } from "react";
import { usePlatform } from "@/lib/platform/context";

/**
 * Opens the place where a source's API key is entered: Settings → Sources on
 * the desktop (its own window), or the Sources section of the web Settings
 * page.
 */
export const useOpenProviderKeySettings = (): (() => void) => {
	const platform = usePlatform();
	const navigate = useNavigate();
	return useCallback(() => {
		if (platform.capabilities.supportsNativeWindows) {
			void platform.window.openSettingsSources();
			return;
		}
		void navigate({ to: "/settings" }).then(() => {
			requestAnimationFrame(() => {
				document
					.getElementById("settings-metadata")
					?.scrollIntoView({ block: "start", behavior: "smooth" });
			});
		});
	}, [navigate, platform]);
};
