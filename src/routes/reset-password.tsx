import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Phone } from "@/components/Coach";
import { Button } from "@/components/ui/button";
import { supabase, completeAccountReturn } from "@/lib/account";
export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: "Reset password · Nirvana" },
      { name: "description", content: "Securely reset your Nirvana account password." },
      { property: "og:title", content: "Reset password · Nirvana" },
      { property: "og:description", content: "Securely reset your Nirvana account password." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ResetPassword,
});
function ResetPassword() {
  const [valid, setValid] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void completeAccountReturn()
      .then(setValid)
      .catch((e) => setError(e instanceof Error ? e.message : "Reset link is invalid."));
  }, []);
  const submit = async () => {
    if (!valid) return;
    if (password !== confirmation) {
      setError("Passwords don’t match.");
      return;
    }
    setBusy(true);
    const r = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (r.error) setError(r.error.message);
    else setDone(true);
  };
  return (
    <Phone>
      <div className="overflow-y-auto px-6 py-10">
        <h1 className="text-[28px] font-bold">Reset password</h1>
        {done ? (
          <p role="status" className="my-5">
            Your password has been updated.
          </p>
        ) : !valid ? (
          <p className="my-5 text-muted-foreground">
            Open the password reset link from your email to continue.
          </p>
        ) : (
          <form
            className="my-6 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            {[
              ["New password", password, setPassword],
              ["Confirm password", confirmation, setConfirmation],
            ].map(([label, value, setter], i) => (
              <label key={i} className="block text-sm font-medium">
                {label as string}
                <input
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={value as string}
                  onChange={(e) => (setter as (s: string) => void)(e.target.value)}
                  className="mt-2 h-11 w-full rounded-xl border border-input bg-card px-3"
                />
              </label>
            ))}
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <Button disabled={busy} className="w-full rounded-full">
              {busy ? "Updating…" : "Save password"}
            </Button>
          </form>
        )}
        <Button asChild variant="outline" className="rounded-full">
          <Link to="/auth">Back to sign in</Link>
        </Button>
      </div>
    </Phone>
  );
}
