import { createGoogle } from "@ai-sdk/google";

export function geminiConfig() {
  const key = process.env["GEMINI_API_KEY"]?.trim();
  if (!key) throw new Error("Gemini isn't configured yet. Add your Gemini API key on the server.");
  return {
    key,
    chatModel: process.env["GEMINI_CHAT_MODEL"]?.trim() || "gemini-3.8-flash",
    liveModel: process.env["GEMINI_LIVE_MODEL"]?.trim() || "gemini-3.8-live",
    voice: process.env["GEMINI_VOICE"]?.trim() || "Kore",
  };
}

export function geminiChatModel() {
  const config = geminiConfig();
  return createGoogle({ apiKey: config.key })(config.chatModel);
}
