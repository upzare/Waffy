import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { Check, LogOut, RefreshCw, UserRound } from "lucide-react";
import { SignInButton, useWaffySignIn } from "@/components/sign-in-button";
import { getUsage, refreshProfile, signOut, type Profile, type Usage } from "@/lib/auth";
import { assignStages, MODEL_STAGES } from "@/lib/llm/model";
import { WAFFY_PROVIDER } from "@/lib/llm/providers";
import type { Settings } from "@/types";
import {
  badgeOn,
  panel,
  panelSubtitle,
  panelTitle,
  primaryButton,
  secondaryButton,
} from "../styles";

const resetTime = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

function UsageMeter({ label, value }: { label: string; value: Usage["fiveHour"] }) {
  const { usedPercent, remainingPercent, resetAt } = value;
  const usedLabel = `${usedPercent}% used`;
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <h4 className="text-sm font-medium">{label}</h4>
        <span className="font-mono text-xs text-white/70">{usedLabel}</span>
      </div>
      <div
        role="meter"
        aria-label={label}
        aria-valuenow={usedPercent}
        aria-valuetext={usedLabel}
        aria-valuemin={0}
        aria-valuemax={100}
        className="my-3 h-2 overflow-hidden rounded-full bg-white/10"
      >
        <div className="h-full rounded-full bg-[#00ff00]" style={{ width: usedPercent + "%" }} />
      </div>
      <div className="flex flex-wrap justify-between gap-1 text-xs text-white/55">
        <span>{remainingPercent}% available</span>
        {resetAt ? (
          <time dateTime={resetAt}>Resets {resetTime.format(new Date(resetAt))}</time>
        ) : (
          <span>Not started yet</span>
        )}
      </div>
    </div>
  );
}

function AccountUsage({ loginId }: { loginId: string }) {
  const [usage, setUsage] = useState<Usage>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    // useAccount already checks the session when the settings page opens.
    void Promise.allSettled([
      attempt ? refreshProfile(loginId) : undefined,
      getUsage(loginId),
    ]).then(([profile, snapshot]) => {
      if (!active) return;
      if (snapshot.status === "fulfilled") setUsage(snapshot.value);
      if (snapshot.status === "rejected") setError("Couldn’t refresh usage. Please try again.");
      else if (profile.status === "rejected") setError("Couldn’t refresh your account details.");
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [loginId, attempt]);

  return (
    <section className={panel} aria-busy={loading}>
      <div className="flex items-center justify-between gap-3">
        <h3 className={panelTitle}>Usage</h3>
        <button
          type="button"
          disabled={loading}
          className={secondaryButton + " gap-2 disabled:opacity-50"}
          onClick={() => setAttempt((value) => value + 1)}
        >
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
        </button>
      </div>
      {loading && !usage && (
        <p className={panelSubtitle} role="status">
          Checking usage…
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-red">
          {error}
        </p>
      )}
      {usage && (
        <div className="mt-5 grid gap-7">
          <UsageMeter label="Five-hour limit" value={usage.fiveHour} />
          <UsageMeter label="Weekly limit" value={usage.weekly} />
          <p className="text-xs leading-relaxed text-white/55">
            Usage updates once a response finishes and may take a moment to appear here.
          </p>
        </div>
      )}
    </section>
  );
}

interface AccountProps {
  profile: Profile | null | undefined;
  settings: Settings;
  setSettings: Dispatch<SetStateAction<Settings>>;
  saving: boolean;
}

export default function AccountSection({ profile, settings, setSettings, saving }: AccountProps) {
  const login = useWaffySignIn();
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState("");
  const [imageFailed, setImageFailed] = useState(false);

  if (profile === undefined)
    return (
      <p role="status" className={panelSubtitle}>
        Loading account…
      </p>
    );
  if (!profile)
    return (
      <section className={panel}>
        <h3 className={panelTitle}>Sign in to Waffy</h3>
        <p className={panelSubtitle + " mb-5"}>
          Sign in to use Waffy inference and manage your plan, usage, and settings.
        </p>
        <SignInButton className={primaryButton} {...login} />
      </section>
    );

  const { user, loginId } = profile;
  const isWaffy = MODEL_STAGES.every((stage) => settings.models[stage]?.provider === "waffy");
  const logout = async (localOnly: boolean) => {
    setLeaving(true);
    try {
      await signOut(loginId, { localOnly });
    } catch {
      setError(
        localOnly
          ? "Couldn’t disconnect this browser."
          : "Couldn’t sign out. Check your connection and try again."
      );
      setLeaving(false);
    }
  };

  return (
    <>
      <section className={panel}>
        <div className="flex flex-wrap items-center gap-4">
          {user.image?.startsWith("https://") && !imageFailed ? (
            <img
              alt=""
              src={user.image}
              referrerPolicy="no-referrer"
              onError={() => setImageFailed(true)}
              className="h-14 w-14 rounded-full object-cover"
            />
          ) : (
            <span className="grid h-14 w-14 place-items-center rounded-full bg-white/10">
              <UserRound size={26} />
            </span>
          )}
          <div className="min-w-0 flex-[1_1_12rem]">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="truncate text-base font-bold">{user.name}</h3>
              <span className={badgeOn}>{user.tier}</span>
            </div>
            <p className={panelSubtitle + " break-all"}>{user.email}</p>
          </div>
          <button
            type="button"
            className={secondaryButton + " w-full gap-2 sm:w-auto"}
            disabled={leaving}
            onClick={() => logout(false)}
          >
            <LogOut size={15} /> {leaving ? "Signing out…" : "Sign out"}
          </button>
        </div>
        {error && (
          <div className="mt-3 text-sm">
            <p role="alert" className="text-red">
              {error}
            </p>
            <p className={panelSubtitle}>
              Disconnecting locally removes the account from this browser. The server session will
              remain valid until it expires.
            </p>
            <button
              type="button"
              className={secondaryButton + " mt-3"}
              disabled={leaving}
              onClick={() => logout(true)}
            >
              Disconnect locally
            </button>
          </div>
        )}
      </section>
      <AccountUsage loginId={loginId} />
      <section className={panel}>
        <h3 className={panelTitle}>Model preferences</h3>
        <p className={panelSubtitle}>
          Waffy automatically selects a model for each task. However, you can configure individual models{" "}
          <a href="#models" className="text-white/80 hover:text-white underline">
            here
          </a>
          .
        </p>
        {isWaffy ? (
          <p role="status" className="mt-4 flex items-center gap-2 text-sm">
            <Check size={16} className="text-[#00ff00]" /> Waffy selected for all models
          </p>
        ) : (
          <button
            type="button"
            disabled={saving || leaving}
            className={primaryButton + " mt-4 disabled:opacity-50"}
            onClick={() =>
              setSettings((prev) => ({
                ...prev,
                models: assignStages("waffy", WAFFY_PROVIDER.model),
              }))
            }
          >
            Use Waffy for all models
          </button>
        )}
      </section>
    </>
  );
}
