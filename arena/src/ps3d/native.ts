/**
 * PS3D: access to the Android shell (see android/…/JsBridge.kt). In a normal
 * browser there is no bridge and these helpers are unused.
 */
type Bridge = {
  httpPost(url: string, formJson: string, callbackId: string): void;
  httpGet(url: string, callbackId: string): void;
  assetPackStatus(): string;
  startAssetDownload(indexUrl: string): void;
  importAssetPackZip(): void;
  verifyAssetPack(): void;
};

declare global {
  interface Window {
    AndroidBridge?: Bridge;
    __ps3dHttpCallback?: (id: string, body: string) => void;
    __ps3dPackProgress?: (progress: PackProgress) => void;
  }
}

export type PackProgress = { phase: string; done: number; total: number; file?: string; error?: string };

const pending = new Map<string, (body: string) => void>();

export const bridge = (): Bridge | undefined => (typeof window === 'undefined' ? undefined : window.AndroidBridge);
export const hasNative = () => !!bridge();

function install() {
  window.__ps3dHttpCallback = (id, body) => {
    pending.get(id)?.(body);
    pending.delete(id);
  };
}

/** POST through the native shell: the login server sends no CORS headers. */
export function nativePost(url: string, form: Record<string, string>): Promise<string> {
  install();
  const id = Math.random().toString(36).slice(2);
  return new Promise(resolve => {
    pending.set(id, resolve);
    bridge()!.httpPost(url, JSON.stringify(form), id);
  });
}
