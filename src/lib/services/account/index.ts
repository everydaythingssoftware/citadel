import { isDesktop } from "@/lib/platform/runtime";
import { tauriAccountService } from "./tauri";
import { webAccountService } from "./web";

export type { AccountService, ProviderCredentialSummary } from "./types";
export const accountService = isDesktop
	? tauriAccountService
	: webAccountService;
