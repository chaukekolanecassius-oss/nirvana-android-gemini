import { createServerFn } from "@tanstack/react-start";

export const runtimeStatus = createServerFn({ method: "GET" }).handler(async () => {
  const { gmailConfigured } = await import("./gmail-direct.server");
  return { gemini: Boolean(process.env["GEMINI_API_KEY"]), gmail: gmailConfigured() };
});
