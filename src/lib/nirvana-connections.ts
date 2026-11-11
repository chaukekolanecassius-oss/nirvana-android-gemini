export const categories = ["All", "Email", "Messages", "Calendars", "Files", "Work", "Lifestyle"] as const;
export type ConnectionCategory = typeof categories[number];
export type ConnectionService = { id: string; name: string; category: ConnectionCategory; symbol: string; tone: string; abilities: string[] };
export const connectionServices: ConnectionService[] = [
  { id: "google_mail", name: "Gmail", category: "Email", symbol: "mail", tone: "coral", abilities: ["Find important emails", "Draft replies", "Turn emails into to-dos"] },
  { id: "microsoft_outlook", name: "Outlook", category: "Email", symbol: "mail", tone: "blue", abilities: ["Review your inbox", "Draft email replies", "Find upcoming meetings"] },
  { id: "slack", name: "Slack", category: "Messages", symbol: "hash", tone: "rose", abilities: ["Catch up on conversations", "Find action items", "Prepare messages"] },
  { id: "microsoft_teams", name: "Microsoft Teams", category: "Messages", symbol: "messages", tone: "blue", abilities: ["Review team conversations", "Prepare messages", "Follow channel updates"] },
  { id: "whatsapp", name: "WhatsApp", category: "Messages", symbol: "messages", tone: "mint", abilities: ["Chat with Nirvana on WhatsApp", "Get reminders as messages", "Add to-dos by message"] },
  { id: "telegram", name: "Telegram", category: "Messages", symbol: "messages", tone: "blue", abilities: ["Chat with Nirvana on Telegram", "Get reminders as messages", "Save notes by message"] },
  { id: "discord", name: "Discord", category: "Messages", symbol: "messages", tone: "blue", abilities: ["Catch up on servers", "Find mentions", "Prepare messages"] },
  { id: "google_calendar", name: "Google Calendar", category: "Calendars", symbol: "calendar", tone: "blue", abilities: ["Review upcoming events", "Find free time", "Prepare calendar events"] },
  { id: "calendly", name: "Calendly", category: "Calendars", symbol: "calendar", tone: "mint", abilities: ["Review bookings", "Find scheduling links", "Plan around appointments"] },
  { id: "google_drive", name: "Google Drive", category: "Files", symbol: "folder", tone: "mint", abilities: ["Find your files", "Read documents", "Organize file-related tasks"] },
  { id: "google_docs", name: "Google Docs", category: "Files", symbol: "file", tone: "blue", abilities: ["Read documents", "Prepare document edits", "Extract action items"] },
  { id: "google_sheets", name: "Google Sheets", category: "Files", symbol: "table", tone: "mint", abilities: ["Read spreadsheets", "Prepare updates", "Review tracked tasks"] },
  { id: "google_slides", name: "Google Slides", category: "Files", symbol: "file", tone: "gold", abilities: ["Read presentations", "Prepare slide content", "Plan presentation work"] },
  { id: "microsoft_onedrive", name: "OneDrive", category: "Files", symbol: "cloud", tone: "blue", abilities: ["Find files", "Read shared documents", "Review file-related tasks"] },
  { id: "microsoft_onenote", name: "OneNote", category: "Files", symbol: "book", tone: "rose", abilities: ["Review notebooks", "Find saved notes", "Prepare new notes"] },
  { id: "microsoft_excel", name: "Microsoft Excel", category: "Files", symbol: "table", tone: "mint", abilities: ["Read workbooks", "Review spreadsheet data", "Prepare updates"] },
  { id: "microsoft_word", name: "Microsoft Word", category: "Files", symbol: "file", tone: "blue", abilities: ["Read documents", "Prepare document content", "Extract to-dos"] },
  { id: "notion", name: "Notion", category: "Work", symbol: "book", tone: "neutral", abilities: ["Find pages", "Review project notes", "Prepare page updates"] },
  { id: "linear", name: "Linear", category: "Work", symbol: "check", tone: "blue", abilities: ["Review assigned issues", "Prioritize work", "Prepare issue updates"] },
  { id: "github", name: "GitHub", category: "Work", symbol: "code", tone: "neutral", abilities: ["Review issues", "Follow pull requests", "Plan development tasks"] },
  { id: "gitlab", name: "GitLab", category: "Work", symbol: "code", tone: "coral", abilities: ["Review project issues", "Follow merge requests", "Organize development work"] },
  { id: "hubspot", name: "HubSpot", category: "Work", symbol: "people", tone: "coral", abilities: ["Review contacts", "Plan follow-ups", "Review sales tasks"] },
  { id: "salesforce", name: "Salesforce", category: "Work", symbol: "cloud", tone: "blue", abilities: ["Review customer records", "Plan follow-ups", "Review sales activity"] },
  { id: "oura", name: "Oura", category: "Lifestyle", symbol: "heart", tone: "gold", abilities: ["Review sleep data", "Review activity", "Plan routines around readiness"] },
  { id: "spotify", name: "Spotify", category: "Lifestyle", symbol: "heart", tone: "mint", abilities: ["Play focus music", "Build playlists for plans", "Review listening habits"] },
  { id: "instagram", name: "Instagram", category: "Lifestyle", symbol: "people", tone: "rose", abilities: ["Prepare post captions", "Plan content", "Review messages"] },
  { id: "linkedin", name: "LinkedIn", category: "Lifestyle", symbol: "people", tone: "blue", abilities: ["Review your profile", "Prepare post content", "Plan professional updates"] },
];

export function filterServices(query: string, category: ConnectionCategory) {
  const term = query.trim().toLowerCase();
  return connectionServices.filter(s => (category === "All" || s.category === category) && `${s.name} ${s.category} ${s.abilities.join(" ")}`.toLowerCase().includes(term));
}

// No provider clients have been linked. Never infer connection from sign-in.
export function connectionState(signedIn: boolean, clientConfigured: boolean) {
  if (!signedIn) return "sign-in-needed";
  return clientConfigured ? "ready-to-connect" : "setup-needed";
}
// Services whose owner setup is complete; users can connect these themselves.
export const configuredServices = new Set(["google_mail"]);
