import { sdkPath } from "./boot-library";

let sdk: Promise<typeof import("unkernel/web")> | undefined;

export function unkernel() {
  const url = new URL(sdkPath + "web.mjs", self.location.href).href;
  sdk ??= import(/* webpackIgnore: true */ url).catch((error) => {
    sdk = undefined;
    throw error;
  }) as Promise<typeof import("unkernel/web")>;
  return sdk;
}
