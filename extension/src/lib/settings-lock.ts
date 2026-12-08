export function withSettingsLock<T>(operation: () => Promise<T>): Promise<T> {
  return navigator.locks.request("app-settings", operation);
}
