import { fireEvent, render, screen, waitFor, cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GmailConnect } from "@/components/GmailConnect";
import type { NirvanaCapacitor } from "@/lib/gmail-oauth";

const mocks = vi.hoisted(() => ({ start: vi.fn(), complete: vi.fn(), invalidate: vi.fn() }));
vi.mock("@/lib/gmail.functions", () => ({
  startGmailConnect: mocks.start, completeGmailConnect: mocks.complete,
  gmailStatus: vi.fn(), gmailInbox: vi.fn(), disconnectGmail: vi.fn(),
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({ data: { connected: false }, isLoading: false }),
  useQueryClient: () => ({ invalidateQueries: mocks.invalidate }),
}));
const nativeWindow = window as Window & { Capacitor?: NirvanaCapacitor };
afterEach(() => { cleanup(); delete nativeWindow.Capacitor; vi.restoreAllMocks(); vi.clearAllMocks(); });

function setup(capacitor?: NirvanaCapacitor) {
  if (capacitor) nativeWindow.Capacitor = capacitor;
  else delete nativeWindow.Capacitor;
  const popup = { closed: false, close: vi.fn(), location: { href: "" } };
  const open = vi.spyOn(window, "open").mockReturnValue(popup as unknown as Window);
  mocks.start.mockResolvedValue({ authorizationUrl: "https://accounts.example/authorize" });
  render(<GmailConnect />);
  return { popup, open };
}

async function finish(popup: ReturnType<typeof setup>["popup"]) {
  await waitFor(() => expect(popup.location.href).toBe("https://accounts.example/authorize"));
  // A same-origin message from any other window must still be ignored.
  window.dispatchEvent(new MessageEvent("message", { origin: window.location.origin, source: window,
    data: { type: "appUserConnectorOAuthComplete", connectorId: "google_mail", code: "test-code" } }));
  expect(mocks.complete).not.toHaveBeenCalled();
  window.dispatchEvent(new MessageEvent("message", { origin: "https://other.example", source: popup as unknown as Window,
    data: { type: "appUserConnectorOAuthComplete", connectorId: "google_mail", code: "test-code" } }));
  expect(mocks.complete).not.toHaveBeenCalled();
  window.dispatchEvent(new MessageEvent("message", { origin: window.location.origin, source: popup as unknown as Window,
    data: { type: "appUserConnectorOAuthComplete", connectorId: "google_mail", code: "test-code" } }));
  await waitFor(() => expect(mocks.complete).toHaveBeenCalledWith({ data: { code: "test-code" } }));
}

describe("Gmail connection binding", () => {
  it.each([undefined, "web", "ios"])("keeps web/non-Android flow without native preparation (%s)", async (platform) => {
    const prepareGmail = vi.fn();
    const { popup, open } = setup(platform ? {
      isNativePlatform: () => platform !== "web", getPlatform: () => platform,
      Plugins: { NirvanaOAuth: { prepareGmail } },
    } : undefined);
    fireEvent.click(screen.getByRole("button", { name: "Connect Gmail" }));
    expect(open).toHaveBeenCalledWith("", "nirvana-google", "width=520,height=700");
    expect(mocks.start).toHaveBeenCalledWith();
    expect(prepareGmail).not.toHaveBeenCalled();
    await finish(popup);
  });
  it("awaits Android preparation before opening the same popup and starting OAuth", async () => {
    const nonce = "A".repeat(43);
    let resolvePreparation: ((value: { nonce: string }) => void) | undefined;
    const prepareGmail = vi.fn(() => new Promise<{ nonce: string }>((resolve) => { resolvePreparation = resolve; }));
    const { popup, open } = setup({ isNativePlatform: () => true, getPlatform: () => "android",
      Plugins: { NirvanaOAuth: { prepareGmail } } });
    fireEvent.click(screen.getByRole("button", { name: "Connect Gmail" }));
    expect(prepareGmail).toHaveBeenCalledOnce();
    expect(open).not.toHaveBeenCalled();
    expect(mocks.start).not.toHaveBeenCalled();
    resolvePreparation?.({ nonce });
    await waitFor(() => expect(mocks.start).toHaveBeenCalledWith({ data: { nativeReturnNonce: nonce } }));
    const openOrder = open.mock.invocationCallOrder[0];
    const startOrder = mocks.start.mock.invocationCallOrder[0];
    if (openOrder === undefined || startOrder === undefined) throw new Error("Missing OAuth calls");
    expect(openOrder).toBeLessThan(startOrder);
    await finish(popup);
  });
  it("does not open a popup or start OAuth if native preparation fails", async () => {
    const { open } = setup({ isNativePlatform: () => true, getPlatform: () => "android",
      Plugins: { NirvanaOAuth: { prepareGmail: vi.fn().mockRejectedValue(new Error("Preparation failed")) } } });
    fireEvent.click(screen.getByRole("button", { name: "Connect Gmail" }));
    await screen.findByRole("alert");
    expect(open).not.toHaveBeenCalled();
    expect(mocks.start).not.toHaveBeenCalled();
  });
});
