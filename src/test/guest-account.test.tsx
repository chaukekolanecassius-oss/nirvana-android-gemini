import { render, screen, waitFor, cleanup } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { NirvanaAccount, useNirvanaAccount } from "@/components/NirvanaAccount";
import { accountHeaders } from "@/lib/account";

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
it("loads guest content without Supabase configuration or a network request", async () => {
  vi.stubEnv("VITE_SUPABASE_URL", "");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "");
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  function Guest() {
    const account = useNirvanaAccount();
    return <p>{account.loading ? "Loading" : account.user ? "Signed in" : "Guest ready"}</p>;
  }
  render(
    <NirvanaAccount>
      <Guest />
    </NirvanaAccount>,
  );
  await waitFor(() => expect(screen.getByText("Guest ready")).toBeInTheDocument());
  expect(await accountHeaders()).toEqual({});
  expect(fetch).not.toHaveBeenCalled();
});
