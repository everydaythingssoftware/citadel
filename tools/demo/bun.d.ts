// Bun sets import.meta.main; declared here so tsconfig.node.json can type-check
// the demo scripts without adding bun-types.
interface ImportMeta {
	readonly main: boolean;
}
