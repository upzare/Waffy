export const SUMMARIZE_PAGE_ACTION = "SUMMARIZE_PAGE";
export const ASK_SELECTION_ACTION = "ASK_SELECTION";
const PENDING_PANEL_ACTION_TTL_MS = 30_000;

export type AskSelectionRequest = { action: typeof ASK_SELECTION_ACTION; text: string };

export type PanelAction =
  | { type: typeof SUMMARIZE_PAGE_ACTION; tabId: number }
  | { type: typeof ASK_SELECTION_ACTION; text: string };

type PendingPanelAction = PanelAction & { createdAt: number };

const pendingActionsKey = (windowId: number) => `pendingPanelActions:${windowId}`;

async function readPendingActions(key: string) {
  const stored = await chrome.storage.session.get(key);
  const actions = (stored[key] ?? []) as PendingPanelAction[];
  const cutoff = Date.now() - PENDING_PANEL_ACTION_TTL_MS;
  return actions.filter(({ createdAt }) => createdAt >= cutoff);
}

export async function openPanelForAction(windowId: number | undefined, action: PanelAction) {
  if (windowId == null) return false;
  try {
    // Call open before awaiting anything so Chrome can use the click's user gesture.
    await chrome.sidePanel.open({ windowId });
    const key = pendingActionsKey(windowId);
    await navigator.locks.request(key, async () => {
      const actions = await readPendingActions(key);
      await chrome.storage.session.set({
        [key]: [...actions, { ...action, createdAt: Date.now() }],
      });
    });
    return true;
  } catch (error) {
    console.error("Couldn't open Waffy for the requested action:", error);
    return false;
  }
}

function takePendingActions(key: string): Promise<PanelAction[]> {
  return navigator.locks.request(key, async () => {
    const actions = await readPendingActions(key);
    await chrome.storage.session.remove(key);
    return actions;
  });
}

export function clearPendingPanelActions(windowId: number) {
  const key = pendingActionsKey(windowId);
  return navigator.locks.request(key, () => chrome.storage.session.remove(key));
}

export function listenForPanelActions(
  onAction: (action: PanelAction) => Promise<void>,
  onError: () => void
) {
  let disposed = false;
  let delivery = Promise.resolve();
  let key: string | undefined;

  const deliver = (changes?: Record<string, chrome.storage.StorageChange>) => {
    const actionKey = key;
    if (disposed || !actionKey || (changes && !changes[actionKey]?.newValue)) return;
    delivery = delivery
      .then(async () => {
        if (disposed) return;
        for (const action of await takePendingActions(actionKey)) {
          if (disposed) return;
          await onAction(action);
        }
      })
      .catch(onError);
  };

  void chrome.windows
    .getCurrent()
    .then(({ id }) => {
      if (disposed || id == null) return;
      key = pendingActionsKey(id);
      chrome.storage.session.onChanged.addListener(deliver);
      deliver();
    })
    .catch(onError);

  return () => {
    disposed = true;
    chrome.storage.session.onChanged.removeListener(deliver);
  };
}
