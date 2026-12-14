import { defineConfig } from "vitest/config";
import Icons from "unplugin-icons/vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { TanStackRouterVite } from "@tanstack/router-vite-plugin";
import { ports } from "./tools/dev/worktree";

const devPort = async (command: "serve" | "build"): Promise<number> => {
	if (command !== "serve" || process.env.VITEST) return 1420;
	if (process.env.CITADEL_DEV_PORT) return Number(process.env.CITADEL_DEV_PORT);
	return (await ports()).web;
};

export default defineConfig(async ({ command }) => ({
	plugins: [react(), Icons(), TanStackRouterVite()],
	resolve: {
		alias: {
			"@": path.resolve(__dirname, "./src"),
			$lib: path.resolve(__dirname, "./src/lib"),
		},
	},
	// 1. prevent vite from obscuring rust errors
	clearScreen: false,
	server: {
		// Each linked worktree gets its own port; see tools/dev/worktree.ts.
		port: await devPort(command),
        proxy: process.env.CITADEL_API_URL ? {"/api": {target: process.env.CITADEL_API_URL, changeOrigin: false}} : undefined,
		// 2. tauri expects a fixed port, fail if that port is not available
		strictPort: true,
		// A phone on the LAN opens `http://<computer>.local:1420` (`dev:web -- --host`).
		allowedHosts: [".local"],
		watch: {
			// 3. tell vite to ignore watching `src-tauri`
			ignored: ["**/src-tauri/**"],
		},
	},
	test: {
		include: [
			"src/**/*.{test,spec}.{js,ts}",
			"tools/dev/**/*.test.ts",
			"tools/fixtures/**/*.test.ts",
			"tools/testing/**/*.test.ts",
			"tools/release/**/*.test.mjs",
		],
	},
}));
