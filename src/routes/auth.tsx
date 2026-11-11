import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowLeft, LockKeyhole } from "lucide-react";
import { Phone, Orb } from "@/components/Coach";
import { Button } from "@/components/ui/button";
import { useNirvanaAccount } from "@/components/NirvanaAccount";
import { supabase, accountsConfigured, signInWithGoogle } from "@/lib/account";
export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Your private account · Nirvana" },
      {
        name: "description",
        content: "Sign in to your private Nirvana account. Guest chat remains available.",
      },
      { property: "og:title", content: "Your private account · Nirvana" },
      {
        property: "og:description",
        content: "Optional private accounts for personal service connections.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Auth,
});
function Auth() {
  const [mode, setMode] = useState<"signin" | "signup" | "reset">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const { user, error: accountError } = useNirvanaAccount();
  const navigate = useNavigate();
  useEffect(() => {
    if (user) void navigate({ to: "/connections", replace: true });
  }, [user, navigate]);
  const submit = async () => {
    sessionStorage.removeItem("nirvana-account-state");
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (mode === "reset") {
        const r = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (r.error) throw r.error;
        setNotice(
          "If an account exists, a password reset link is on its way. Check your inbox and spam folder.",
        );
      } else if (mode === "signup") {
        const r = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: `${window.location.origin}/auth` },
        });
        if (r.error) throw r.error;
        if (r.data.session) await navigate({ to: "/connections" });
        else setNotice("Check your email to confirm your account, then sign in.");
      } else {
        const r = await supabase.auth.signInWithPassword({ email, password });
        if (r.error) throw r.error;
        await navigate({ to: "/connections" });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  };
  const social = async () => {
    setError("");
    setBusy(true);
    try {
      await signInWithGoogle();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sign-in failed.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Phone>
      <header className="px-4 pt-3">
        <Button asChild variant="ghost" className="rounded-full">
          <Link to="/connections">
            <ArrowLeft />
            Connections
          </Link>
        </Button>
      </header>
      <div className="flex-1 overflow-y-auto px-6 pb-8 pt-6">
        <Orb size={72} className="mx-auto" />
        <h1 className="mt-5 text-center text-[28px] font-bold">
          {mode === "signup"
            ? "Your private account"
            : mode === "reset"
              ? "Reset your password"
              : "Welcome to Nirvana"}
        </h1>
        <p className="mt-2 text-center text-sm text-muted-foreground">
          {mode === "reset"
            ? "We’ll email you a secure reset link."
            : "Personal connections start with a private account."}
        </p>
        {!accountsConfigured() && (
          <p role="status" className="mt-4 text-center text-sm text-muted-foreground">
            Account setup is still in progress. You can use Nirvana as a guest.
          </p>
        )}
        {mode !== "reset" && (
          <div className="mt-6 space-y-3">
            <Button
              variant="outline"
              disabled={busy || !accountsConfigured()}
              onClick={() => void social()}
              className="google-auth-button h-11 w-full rounded-full"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-[18px] w-[18px]">
                <path
                  fill="#4285F4"
                  d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                />
              </svg>
              Continue with Google
            </Button>
            <p className="py-1 text-center text-xs text-muted-foreground">or with email</p>
          </div>
        )}
        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <label className="block text-sm font-medium">
            Email
            <input
              required
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1.5 block h-11 w-full rounded-xl border border-input bg-card px-3 outline-none focus:ring-2 focus:ring-ring"
            />
          </label>
          {mode !== "reset" && (
            <label className="block text-sm font-medium">
              Password
              <input
                required
                minLength={8}
                type="password"
                autoComplete={mode === "signup" ? "new-password" : "current-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1.5 block h-11 w-full rounded-xl border border-input bg-card px-3 outline-none focus:ring-2 focus:ring-ring"
              />
            </label>
          )}
          {(error || accountError) && (
            <p role="alert" className="text-sm text-destructive">
              {error || accountError}
            </p>
          )}
          {notice && (
            <p role="status" className="text-sm text-foreground">
              {notice}
            </p>
          )}
          <Button disabled={busy || !accountsConfigured()} className="h-11 w-full rounded-full">
            {busy
              ? "Please wait…"
              : mode === "signup"
                ? "Create account"
                : mode === "reset"
                  ? "Send reset link"
                  : "Sign in"}
          </Button>
        </form>
        <div className="mt-3 flex flex-col items-center">
          <Button
            variant="link"
            onClick={() => {
              setMode(mode === "signup" ? "signin" : "signup");
              setNotice("");
              setError("");
            }}
          >
            {mode === "signup" ? "Already have an account? Sign in" : "Create an account"}
          </Button>
          <Button
            variant="link"
            onClick={() => {
              setMode(mode === "reset" ? "signin" : "reset");
              setNotice("");
              setError("");
            }}
          >
            {mode === "reset" ? "Back to sign in" : "Forgot password?"}
          </Button>
        </div>
        <p className="mt-4 flex items-center justify-center gap-2 text-xs text-muted-foreground">
          <LockKeyhole className="h-3 w-3" />
          Signing in doesn’t connect any services.
        </p>
        <Button asChild variant="ghost" className="mt-4 w-full rounded-full">
          <Link to="/">Continue without an account</Link>
        </Button>
      </div>
    </Phone>
  );
}
