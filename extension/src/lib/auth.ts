import { z } from "zod";
import { restrictLocalStorageAccess } from "./helper";
import { equalJson } from "./utils";

const auth = import.meta.env.WAFFY_AUTH_URL;
const inference = import.meta.env.WAFFY_INFERENCE_URL;
export const accountKey = "waffyAccount";

const accountSchema = z.object({
  user: z.object({
    id: z.string().min(1),
    name: z.string(),
    email: z.string(),
    image: z.string().nullable(),
    tier: z.string(),
  }),
  session: z.object({
    id: z.string().min(1),
    token: z.string().min(1),
    expiresAt: z.iso.datetime().refine((value) => Date.parse(value) > Date.now()),
  }),
});
type Account = z.infer<typeof accountSchema>;
export type Profile = { user: Account["user"]; loginId: string };

const percent = z.int().min(0).max(100);
const windowSchema = z.object({
  usedPercent: percent,
  remainingPercent: percent,
  resetAt: z.iso.datetime().nullable(),
});
const usageSchema = z.object({
  tier: z.string(),
  fiveHour: windowSchema,
  weekly: windowSchema,
});

export type Usage = z.infer<typeof usageSchema>;

function endpoint(base: string | undefined, path: string) {
  const url = base && URL.canParse(base) ? new URL(base) : null;
  if (
    !url ||
    url.username ||
    url.password ||
    (url.protocol !== "https:" &&
      !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))
  )
    throw new Error("Waffy service is not configured.");
  return new URL(path, url);
}

function request(url: URL, { token, body }: { token?: string; body?: object }) {
  const headers = new Headers();
  if (token) headers.set("Authorization", "Bearer " + token);
  if (body) headers.set("Content-Type", "application/json");
  return fetch(url, {
    method: body ? "POST" : "GET",
    headers,
    body: body && JSON.stringify(body),
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(20_000),
  });
}

// Serialize account changes across setup, settings and the side panel.
function withAccount<T>(run: (account: Account | null) => T | Promise<T>): Promise<T> {
  return navigator.locks.request(accountKey, async () => {
    const value = (await chrome.storage.local.get(accountKey))[accountKey];
    if (value === undefined) return run(null);
    const account = accountSchema.safeParse(value);
    if (!account.success) await chrome.storage.local.remove(accountKey);
    return run(account.data ?? null);
  });
}

async function saveAccount(account: Account) {
  await restrictLocalStorageAccess();
  await chrome.storage.local.set({ [accountKey]: account });
}

export function readProfile(): Promise<Profile | null> {
  return withAccount((account) => account && { user: account.user, loginId: account.session.id });
}

async function openSignIn() {
  const redirectURL = chrome.identity.getRedirectURL("auth");
  const url = endpoint(auth, "/");
  url.searchParams.set("redirectURL", redirectURL);
  const result = await chrome.identity
    .launchWebAuthFlow({ url: url.href, interactive: true })
    .catch(() => undefined);
  if (!result) throw new Error("Sign-in was cancelled or could not open.");

  // The callback is exactly the registered URL and a single URL-safe code.
  const prefix = redirectURL + "?code=";
  const code = result.slice(prefix.length);
  if (!result.startsWith(prefix) || !/^[\w-]{43}$/.test(code))
    throw new Error("Invalid sign-in response. Please try again.");

  return { code, redirectURL };
}

export function signIn() {
  // An open login window should not block other pages from reading their profile.
  return navigator.locks.request("waffy.sign-in", async () => {
    const current = await withAccount((account) => account && checkSession(account));
    if (current) return;

    const body = await openSignIn();
    try {
      const response = await request(endpoint(auth, "/api/auth/one-time-token/verify"), { body });
      if (!response.ok) throw new Error();
      const account = accountSchema.parse(await response.json());
      await withAccount(() => saveAccount(account));
    } catch {
      throw new Error("Couldn’t sign in to Waffy. Please try again.");
    }
  });
}

const signedOut = () => new Error("Sign in to Waffy in Account settings.");

async function checkSession(current: Account) {
  const response = await request(endpoint(auth, "/api/auth/get-session"), {
    token: current.session.token,
  });
  if (!response.ok && response.status !== 401) throw new Error("Couldn’t retrieve account data.");
  const value = response.ok ? await response.json() : null;
  if (!value) {
    await chrome.storage.local.remove(accountKey);
    return false;
  }
  const next = accountSchema.parse(value);
  if (next.session.id !== current.session.id || next.user.id !== current.user.id) throw signedOut();
  if (!equalJson(next, current)) await saveAccount(next);
  return true;
}

export function refreshProfile(loginId: string) {
  return withAccount(async (account) => {
    if (account?.session.id === loginId) await checkSession(account);
  });
}

function readSession(loginId?: string) {
  return withAccount((account) => {
    if (!account || (loginId !== undefined && account.session.id !== loginId)) throw signedOut();
    return account.session;
  });
}

// Read the current token for every SDK call. A tool follow-up must stay on the
// session that started this model run, even if the user switches accounts.
export function waffyInferenceOptions() {
  let loginId: string | undefined;
  return {
    baseURL: endpoint(inference, "/v1").href,
    async apiKey() {
      const session = await readSession(loginId);
      loginId = session.id;
      return session.token;
    },
    async fetch(url: RequestInfo | URL, init?: RequestInit) {
      const response = await fetch(url, {
        ...init,
        credentials: "omit",
        cache: "no-store",
        redirect: "error",
      });
      if (response.status === 401 && loginId) await refreshProfile(loginId).catch(() => {});
      return response;
    },
  };
}

async function getInferenceData(resource: "usage" | "catalog", loginId?: string) {
  const { id, token } = await readSession(loginId);
  const response = await request(endpoint(inference, "/v1/" + resource), { token });
  if (response.status === 401) await refreshProfile(id);
  if (!response.ok) throw new Error(`Couldn’t retrieve ${resource}.`);
  return response.json();
}

export async function getUsage(loginId: string) {
  return usageSchema.parse(await getInferenceData("usage", loginId));
}

export function fetchWaffyCatalog() {
  return getInferenceData("catalog");
}

export function signOut(loginId: string, { localOnly = false } = {}) {
  return withAccount(async (account) => {
    if (account?.session.id !== loginId) return;
    if (!localOnly) {
      const response = await request(endpoint(auth, "/api/auth/sign-out"), {
        token: account.session.token,
        body: {},
      });
      if (!response.ok && response.status !== 401) throw new Error("Couldn’t sign out of Waffy.");
    }
    await chrome.storage.local.remove(accountKey);
  });
}
