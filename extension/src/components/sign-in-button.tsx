import { useState } from "react";
import { LoaderCircle } from "lucide-react";
import toast from "react-hot-toast";
import { signIn } from "@/lib/auth";
import { errorMessage } from "@/lib/errors";

export function useWaffySignIn(onSuccess?: () => void) {
  const [busy, setBusy] = useState(false);
  const onClick = async () => {
    if (busy) return;
    setBusy(true);
    toast.dismiss("waffy-sign-in");
    try {
      await signIn();
      onSuccess?.();
    } catch (error) {
      toast.error(errorMessage(error, "Couldn’t sign in to Waffy."), { id: "waffy-sign-in" });
    } finally {
      setBusy(false);
    }
  };
  return { busy, onClick };
}

export function SignInButton({
  busy,
  onClick,
  className,
  name,
}: {
  busy: boolean;
  onClick: () => void;
  className: string;
  name?: string;
}) {
  return (
    <button
      type="button"
      disabled={busy}
      aria-busy={busy}
      onClick={onClick}
      className={`${className} min-w-0 gap-2.5 disabled:cursor-wait`}
    >
      {busy && <LoaderCircle size={18} className="animate-spin" aria-hidden />}
      <span className="truncate">
        {busy ? "Signing in…" : name ? `Continue as ${name}` : "Sign in to Waffy"}
      </span>
    </button>
  );
}
