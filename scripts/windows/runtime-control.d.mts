export const projectRoot: string;
export const rootKey: string;
export function pipeName(name: string): string;
export function exclusivePipe(name: string): Promise<() => Promise<void>>;
export function exposeRuntime(role: string, health: () => Record<string, unknown>, stop: () => Promise<void> | void, options?: { onExit?: boolean }): Promise<{ close: () => Promise<void>; record: { pid: number; id: string } }>;
