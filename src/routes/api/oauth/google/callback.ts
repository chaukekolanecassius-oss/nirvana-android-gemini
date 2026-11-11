import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/oauth/google/callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const { finishGmailAuthorization } = await import("@/lib/gmail-direct.server");
          return new Response(null, {
            status: 302,
            headers: {
              Location: await finishGmailAuthorization(request),
              "Cache-Control": "no-store",
              "Referrer-Policy": "no-referrer",
            },
          });
        } catch {
          return new Response("Gmail couldn't connect. Return to Nirvana and connect again.", {
            status: 400,
            headers: { "Cache-Control": "no-store" },
          });
        }
      },
    },
  },
});
