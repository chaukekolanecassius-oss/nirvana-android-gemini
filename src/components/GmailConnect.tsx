import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  startGmailConnect,
  completeGmailConnect,
  gmailStatus,
  gmailInbox,
  disconnectGmail,
} from "@/lib/gmail.functions";
import { prepareNativeGmailOAuth, type NirvanaCapacitor } from "@/lib/gmail-oauth";

function waitForCompletion(popup: Window) {
  return new Promise<string | null>((resolve, reject) => {
    const cleanup = () => {
      window.removeEventListener("message", onMessage);
      window.clearInterval(poll);
    };
    const onMessage = (e: MessageEvent) => {
      const type = e.data?.type;
      if (
        e.origin !== window.location.origin ||
        e.source !== popup ||
        e.data?.connectorId !== "google_mail" ||
        (type !== "appUserConnectorOAuthComplete" && type !== "appUserConnectorOAuthFailed")
      )
        return;
      cleanup();
      if (
        type === "appUserConnectorOAuthComplete" &&
        typeof e.data.code === "string" &&
        e.data.code
      )
        resolve(e.data.code);
      else {
        popup.close();
        reject(new Error("Google didn't finish connecting. Please try again."));
      }
    };
    window.addEventListener("message", onMessage);
    const poll = window.setInterval(() => {
      if (popup.closed) {
        cleanup();
        reject(new Error("The Google window was closed before finishing."));
      }
    }, 500);
  });
}

export function GmailConnect({ userId = "current" }: { userId?: string }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const status = useQuery({ queryKey: ["gmail-status", userId], queryFn: () => gmailStatus() });
  const connected = status.data?.connected === true;
  const inbox = useQuery({
    queryKey: ["gmail-inbox", userId],
    queryFn: () => gmailInbox(),
    enabled: connected,
  });

  const connect = async () => {
    setError("");
    setMessage("");
    let popup: Window | null = null;
    try {
      const preparation = prepareNativeGmailOAuth(
        (window as Window & { Capacitor?: NirvanaCapacitor }).Capacitor,
      );
      const nativeData = preparation ? await preparation : undefined;
      popup = window.open("", "nirvana-google", "width=520,height=700");
      if (!popup) {
        setError("Your browser blocked the Google window. Allow pop-ups and try again.");
        return;
      }
      setBusy(true);
      const { authorizationUrl } = await (nativeData
        ? startGmailConnect({ data: nativeData })
        : startGmailConnect());
      const done = waitForCompletion(popup);
      popup.location.href = authorizationUrl;
      const code = await done;
      if (!code) throw new Error("Google didn't confirm Gmail access. Try connecting again.");
      await completeGmailConnect({ data: { code } });
      await qc.invalidateQueries({ queryKey: ["gmail-status"] });
      await qc.invalidateQueries({ queryKey: ["gmail-inbox"] });
      setMessage(
        connected
          ? "Gmail reconnected."
          : "Gmail connected! Ask Nirvana about your emails in chat.",
      );
    } catch (e) {
      popup?.close();
      setError(e instanceof Error ? e.message : "Couldn't connect Gmail.");
    } finally {
      setBusy(false);
    }
  };
  const disconnect = async () => {
    setBusy(true);
    setError("");
    try {
      await disconnectGmail();
      qc.removeQueries({ queryKey: ["gmail-inbox"] });
      await qc.invalidateQueries({ queryKey: ["gmail-status"] });
      setMessage("Gmail disconnected.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't disconnect.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 border-t border-border pt-4">
      {status.data?.connected === false && status.data.setupNeeded ? (
        <p className="text-sm text-muted-foreground">Gmail is awaiting setup by the app owner.</p>
      ) : status.isLoading ? (
        <p className="text-sm text-muted-foreground">Checking Gmail…</p>
      ) : status.error ? (
        <p role="alert" className="text-sm text-destructive">
          Couldn't check Gmail right now.
        </p>
      ) : connected ? (
        <p className="text-sm">
          Connected as{" "}
          <span className="font-semibold">
            {status.data && "email" in status.data ? status.data.email : ""}
          </span>
        </p>
      ) : status.data && "reconnectRequired" in status.data && status.data.reconnectRequired ? (
        <p className="text-sm text-muted-foreground">Your Gmail access needs to be renewed.</p>
      ) : (
        <p className="text-sm text-muted-foreground">
          Tap connect, choose your Google account and press Allow.
        </p>
      )}
      {connected && inbox.data?.connected && (
        <ul className="space-y-2" aria-label="Latest emails">
          {inbox.data.emails.map((e) => (
            <li key={e.id} className="rounded-xl bg-glass-strong px-3 py-2">
              <p className={`truncate text-sm ${e.unread ? "font-semibold" : ""}`}>{e.subject}</p>
              <p className="truncate text-xs text-muted-foreground">
                {e.from.replace(/<.*>/, "").trim()}
              </p>
            </li>
          ))}
        </ul>
      )}
      {connected && inbox.isLoading && (
        <p className="text-xs text-muted-foreground">Loading latest emails…</p>
      )}
      {message && (
        <p role="status" className="text-sm text-live">
          {message}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {connected ? (
        <Button
          variant="secondary"
          className="w-full rounded-full"
          disabled={busy}
          onClick={() => void disconnect()}
        >
          Disconnect Gmail
        </Button>
      ) : (
        <Button
          className="w-full rounded-full"
          disabled={
            busy ||
            status.isLoading ||
            (status.data?.connected === false && status.data.setupNeeded)
          }
          onClick={() => void connect()}
        >
          {busy
            ? "Connecting…"
            : status.data && "reconnectRequired" in status.data && status.data.reconnectRequired
              ? "Reconnect Gmail"
              : "Connect Gmail"}
        </Button>
      )}
    </div>
  );
}
