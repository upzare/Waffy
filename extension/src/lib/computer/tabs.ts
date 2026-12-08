export function openComputerTab(path: string, signal?: AbortSignal) {
  const url = chrome.runtime.getURL(path);
  return navigator.locks.request(`computer-tab:${url}`, { signal }, async () => {
    const tabs = await chrome.tabs.query({});
    const existing = tabs.find((tab) => (tab.pendingUrl ?? tab.url) === url);
    signal?.throwIfAborted();
    if (existing?.id === undefined) {
      await chrome.tabs.create({ url });
    } else {
      const tab = await chrome.tabs.update(existing.id, { active: true });
      await chrome.windows.update(tab?.windowId ?? existing.windowId, { focused: true });
    }
    return url;
  });
}
