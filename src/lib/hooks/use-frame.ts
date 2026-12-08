import { useMemo } from "react";
import { type Frame, frameFor, frameOverride } from "@/lib/platform/frame";
import { usePlatform } from "@/lib/platform/context";

/** Which platform's frame the window draws: chosen once, at the root. */
export const useFrame = (): Frame => {
	const platform = usePlatform();
	return useMemo(
		() =>
			frameFor({
				os: platform.os,
				desktop: platform.capabilities.supportsNativeWindows,
				override: frameOverride(),
			}),
		[platform],
	);
};
