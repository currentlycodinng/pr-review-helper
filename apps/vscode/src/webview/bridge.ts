import type { HostToWebview, RpcMethod, WebviewToHost } from "../protocol";

interface VsCodeApi {
  postMessage(message: WebviewToHost): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

const vscode = acquireVsCodeApi();
const pending = new Map<
  number,
  { resolve: (value: unknown) => void; reject: (error: Error) => void }
>();
const listeners = new Set<(message: HostToWebview) => void>();
let nextId = 1;

window.addEventListener("message", (event: MessageEvent<HostToWebview>) => {
  const message = event.data;
  if (message.type === "rpcResult") {
    const waiter = pending.get(message.id);
    if (!waiter) return;
    pending.delete(message.id);
    if (message.ok) waiter.resolve(message.value);
    else waiter.reject(new Error(message.error));
    return;
  }
  for (const listener of listeners) listener(message);
});

export function post(message: WebviewToHost): void {
  vscode.postMessage(message);
}

export function rpc<T>(method: RpcMethod, ...args: unknown[]): Promise<T> {
  const id = nextId++;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
    post({ type: "rpc", id, method, args });
  });
}

export function onHostMessage(listener: (message: HostToWebview) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
