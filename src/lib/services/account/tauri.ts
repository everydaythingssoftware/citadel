import {
	commands,
	type ProviderCredentialSummary as SummaryDto,
} from "@/bindings";
import { metadataService } from "@/lib/services/metadata";
import type { AccountService, ProviderCredentialSummary } from "./types";

const unwrap = <T>(
	result: { status: "ok"; data: T } | { status: "error"; error: string },
): T => {
	if (result.status === "error") throw new Error(result.error);
	return result.data;
};

const fromUnixSeconds = (seconds: number): Date => new Date(seconds * 1000);

const toSummary = (info: SummaryDto): ProviderCredentialSummary => ({
	provider: info.provider,
	displayName: info.displayName,
	accountName: info.accountName,
	createdAt: fromUnixSeconds(info.createdAt),
	verifiedAt:
		info.verifiedAt === null ? null : fromUnixSeconds(info.verifiedAt),
	needsReentry: info.needsReentry,
});

export const tauriAccountService: AccountService = {
	listProviderCredentials: async () =>
		unwrap(await commands.clbQueryProviderCredentials()).map(toSummary),
	saveProviderCredential: async (provider, secret) =>
		toSummary(
			unwrap(await commands.clbCmdSaveProviderCredential(provider, secret)),
		),
	removeProviderCredential: async (provider) => {
		unwrap(await commands.clbCmdDeleteProviderCredential(provider));
	},
	testProviderCredential: (provider) => metadataService.test(provider, ""),
	importLegacyProviderKey: async (provider, apiKey) => {
		unwrap(await commands.clbCmdImportLegacyProviderKey(provider, apiKey));
	},
};
