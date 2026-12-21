import { useEffect, useState } from "react";
import { accountKey, readProfile, refreshProfile, type Profile } from "./auth";

export function useAccount() {
  const [profile, setProfile] = useState<Profile | null>();
  useEffect(() => {
    let revision = 0;
    const load = (refresh = false) => {
      const request = ++revision;
      void readProfile()
        .catch(() => null)
        .then((value) => {
          if (request !== revision) return;
          setProfile(value);
          if (refresh && value) void refreshProfile(value.loginId).catch(() => {});
        });
    };
    const onChange = (changes: Record<string, chrome.storage.StorageChange>) => {
      if (changes[accountKey]) load();
    };
    const refresh = () => load(true);
    chrome.storage.local.onChanged.addListener(onChange);
    window.addEventListener("online", refresh);
    refresh();
    return () => {
      revision++;
      chrome.storage.local.onChanged.removeListener(onChange);
      window.removeEventListener("online", refresh);
    };
  }, []);
  return profile;
}
