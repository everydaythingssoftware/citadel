import type {
	NewDeviceKey,
	OpdsDeviceKeys,
	OpdsServiceStatus,
	OpdsStartConfig,
} from "@/bindings";

export interface OpdsClient {
	status(): Promise<OpdsServiceStatus>;
	start(config: OpdsStartConfig): Promise<OpdsServiceStatus>;
	stop(): Promise<OpdsServiceStatus>;
	reconfigure(config: OpdsStartConfig): Promise<OpdsServiceStatus>;
	deviceKeys(): Promise<OpdsDeviceKeys>;
	createDeviceKey(name: string): Promise<NewDeviceKey>;
	rotateDeviceKey(keyId: string): Promise<NewDeviceKey>;
	revokeDeviceKey(keyId: string): Promise<OpdsDeviceKeys>;
	renameUser(username: string): Promise<OpdsDeviceKeys>;
	/** Calls `listener` with each new status as it changes; resolves to a
	 * function that stops listening. */
	onStatusChange(
		listener: (status: OpdsServiceStatus) => void,
	): Promise<() => void>;
	/** Calls `listener` when a device key signs in and its last use is
	 * recorded; resolves to a function that stops listening. */
	onDeviceKeyUsed(listener: () => void): Promise<() => void>;
}
