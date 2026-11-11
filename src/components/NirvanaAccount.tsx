import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase, accountsConfigured, completeAccountReturn } from "@/lib/account";

const AccountContext = createContext<{ user: User | null; loading: boolean; error: string }>({
  user: null,
  loading: true,
  error: "",
});
export function NirvanaAccount({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!accountsConfigured()) {
      setLoading(false);
      return;
    }
    let active = true;
    let revision = 0;
    const refresh = async () => {
      const current = ++revision;
      try {
        await completeAccountReturn();
        const { data } = await supabase.auth.getUser();
        if (active && current === revision) {
          setUser(data.user);
          setError("");
        }
      } catch (e) {
        if (active && current === revision) {
          setUser(null);
          setError(e instanceof Error ? e.message : "Account connection failed.");
        }
      } finally {
        if (active && current === revision) setLoading(false);
      }
    };
    void refresh();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
        revision++;
        setUser(null);
        setLoading(false);
      } else if (
        event === "SIGNED_IN" ||
        event === "USER_UPDATED" ||
        event === "TOKEN_REFRESHED" ||
        event === "PASSWORD_RECOVERY"
      )
        queueMicrotask(() => void refresh());
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);
  return (
    <AccountContext.Provider value={{ user, loading, error }}>{children}</AccountContext.Provider>
  );
}
export const useNirvanaAccount = () => useContext(AccountContext);
