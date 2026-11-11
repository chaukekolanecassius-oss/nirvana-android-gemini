import { serverAccountConfig } from "./account.server";

export function accountAuthorizationRedirect(request: Request) {
  const requestUrl = new URL(request.url);
  const origin = process.env["APP_ORIGIN"] || requestUrl.origin;
  const state = requestUrl.searchParams.get("state") || "";
  if (
    requestUrl.searchParams.get("provider") !== "google" ||
    !/^[a-f0-9]{32}$/i.test(state) ||
    requestUrl.searchParams.get("redirect_uri") !== `${origin}/auth`
  )
    throw new Error("Invalid sign-in request.");
  const authorization = new URL(requestUrl.searchParams.get("authorize_url") || "");
  const { url } = serverAccountConfig();
  if (
    authorization.origin !== new URL(url).origin ||
    authorization.pathname !== "/auth/v1/authorize" ||
    authorization.searchParams.get("provider") !== "google" ||
    authorization.searchParams.get("redirect_to") !== `${origin}/auth?state=${state}` ||
    !authorization.searchParams.get("code_challenge")
  )
    throw new Error("Invalid sign-in destination.");
  return authorization.href;
}
