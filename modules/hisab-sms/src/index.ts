import { requireOptionalNativeModule, type NativeModule, type PermissionResponse } from 'expo';

export type QueuedSms = { body: string; sender: string; receivedAt: number };

type Events = {
  onSharedText: (event: { text: string }) => void;
  onSmsQueued: () => void;
};

declare class HisabSmsModule extends NativeModule<Events> {
  isAutoReadAvailable(): boolean;
  hasSmsPermission(): boolean;
  requestSmsPermission(): Promise<PermissionResponse>;
  consumeSharedText(): string | null;
  drainQueue(): QueuedSms[];
  readInbox(sinceMs: number): Promise<QueuedSms[]>;
}

/** Null on iOS, on the web and in Expo Go, where the native module isn't built in. */
export const HisabSms = requireOptionalNativeModule<HisabSmsModule>('HisabSms');
