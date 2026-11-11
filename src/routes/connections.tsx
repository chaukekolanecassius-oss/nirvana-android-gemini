import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { ArrowLeft, Search, ShieldCheck, CircleCheck, ChevronRight, LogOut } from "lucide-react";
import { Phone, Orb } from "@/components/Coach";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import {
  categories,
  filterServices,
  connectionState,
  type ConnectionCategory,
  type ConnectionService,
} from "@/lib/nirvana-connections";
import { useNirvanaAccount } from "@/components/NirvanaAccount";
import { supabase } from "@/lib/account";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { serviceLogos } from "@/lib/service-logos";
import { runtimeStatus } from "@/lib/runtime.functions";
import { GmailConnect } from "@/components/GmailConnect";

export const Route = createFileRoute("/connections")({
  head: () => ({
    meta: [
      { title: "Connections · Nirvana" },
      {
        name: "description",
        content:
          "Manage personal services for Nirvana: email, messages, calendars, files and work tools.",
      },
      { property: "og:title", content: "Connections · Nirvana" },
      {
        property: "og:description",
        content: "Your personal services, connected privately to Nirvana.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Connections,
});
function ServiceIcon({ service }: { service: ConnectionService }) {
  const [failedId, setFailedId] = useState<string | null>(null);
  const src = serviceLogos[service.id];
  return (
    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-card">
      {src && failedId !== service.id ? (
        <img src={src} alt="" width={28} height={28} onError={() => setFailedId(service.id)} className="h-7 w-7 object-contain" />
      ) : (
        <span aria-hidden="true" className="text-sm font-bold text-muted-foreground">{service.name.split(" ").map(word => word[0]).join("").slice(0, 2)}</span>
      )}
    </span>
  );
}
function Connections() {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<ConnectionCategory>("All");
  const [selected, setSelected] = useState<ConnectionService | null>(null);
  const [error, setError] = useState("");
  const { user, loading } = useNirvanaAccount();
  const client = useQueryClient();
  const runtime = useQuery({ queryKey: ["runtime-status"], queryFn: () => runtimeStatus() });
  const configuredServices = new Set(runtime.data?.gmail ? ["google_mail"] : []);
  const services = filterServices(query, category);
  const state = connectionState(Boolean(user), false);
  const signOut = async () => {
    await client.cancelQueries();
    client.clear();
    const result = await supabase.auth.signOut();
    if (result.error) setError(result.error.message);
  };
  return (
    <Phone>
      <header className="flex shrink-0 items-center justify-between px-4 pt-3">
        <Button asChild variant="ghost" size="icon" className="rounded-full">
          <Link to="/" aria-label="Back to Nirvana">
            <ArrowLeft />
          </Link>
        </Button>
        <span className="text-sm font-semibold">Nirvana</span>
        <Button asChild variant="ghost" size="icon" className="rounded-full">
          <Link to="/call-settings" aria-label="Reminder call settings">
            <Orb size={32} />
          </Link>
        </Button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto pb-6">
        <section className="px-5 pb-5 pt-4">
          <h1 className="text-[32px] font-bold">Connections</h1>
          <div className="mt-4 flex items-center justify-between border-y border-border/60 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <ShieldCheck className="h-5 w-5 shrink-0 text-live" />
              <div className="min-w-0">
                <p className="text-sm font-semibold">
                  {loading
                    ? "Checking account…"
                    : user
                      ? "Private account"
                      : "Your accounts, your choice"}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {user ? user.email : "No services connected"}
                </p>
              </div>
            </div>
            {!loading &&
              (user ? (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Sign out"
                  onClick={() => void signOut()}
                >
                  <LogOut />
                </Button>
              ) : (
                <Button asChild variant="secondary" size="sm" className="rounded-full">
                  <Link to="/auth">Sign in</Link>
                </Button>
              ))}
          </div>
          {error && (
            <p role="alert" className="mt-2 text-sm text-destructive">
              {error}
            </p>
          )}
          <label className="mt-4 flex items-center gap-2 rounded-xl bg-glass-strong px-3 py-2.5">
            <Search className="h-4 w-4 text-muted-foreground" />
            <input
              aria-label="Search services"
              placeholder="Search apps and services"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="min-w-0 flex-1 bg-transparent text-[15px] outline-none"
            />
            {query && (
              <Button variant="ghost" size="sm" onClick={() => setQuery("")}>
                Clear
              </Button>
            )}
          </label>
        </section>
        <div
          className="flex gap-1.5 overflow-x-auto px-5 pb-4"
          role="tablist"
          aria-label="Service categories"
        >
          {categories.map((c) => (
            <Button
              key={c}
              role="tab"
              aria-selected={category === c}
              variant={category === c ? "default" : "ghost"}
              size="sm"
              className="shrink-0 rounded-full"
              onClick={() => setCategory(c)}
            >
              {c}
            </Button>
          ))}
        </div>
        <div className="flex items-center justify-between px-5 pb-2">
          <h2 className="text-xs font-semibold uppercase text-muted-foreground">
            {category === "All" ? "Explore services" : category}
          </h2>
          <span className="text-xs text-muted-foreground">{services.length} services</span>
        </div>
        <ul className="px-5">
          {services.map((service) => (
            <li key={service.id} className="border-b border-border/60">
              <Button
                variant="ghost"
                className="h-auto w-full justify-start gap-3 rounded-none px-0 py-3 text-left whitespace-normal"
                onClick={() => setSelected(service)}
                aria-label={`View ${service.name}`}
              >
                <ServiceIcon service={service} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold">{service.name}</span>
                  <span className="block text-xs font-normal text-muted-foreground">
                    {service.category} ·{" "}
                    {configuredServices.has(service.id) ? "Ready to connect" : "Setup needed"}
                  </span>
                </span>
                <ChevronRight className="text-muted-foreground" />
              </Button>
            </li>
          ))}
        </ul>
        {services.length === 0 && (
          <div className="px-6 py-12 text-center">
            <Search className="mx-auto mb-3 h-7 w-7 text-muted-foreground" />
            <p className="font-semibold">No matching services</p>
            <Button
              variant="link"
              onClick={() => {
                setQuery("");
                setCategory("All");
              }}
            >
              Show all services
            </Button>
          </div>
        )}
      </div>
      <Dialog
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
      >
        <DialogContent className="max-w-[min(390px,calc(100%-2rem))] rounded-2xl bg-card">
          {selected && (
            <>
              <ServiceIcon service={selected} />
              <DialogTitle>{selected.name}</DialogTitle>
              <DialogDescription>
                {configuredServices.has(selected.id)
                  ? user
                    ? "Connect your own account"
                    : "Sign in to connect"
                  : "Not connected · Setup needed"}
              </DialogDescription>
              <h3 className="text-sm font-semibold">After setup, Nirvana could help with</h3>
              <ul className="space-y-3">
                {selected.abilities.map((a) => (
                  <li key={a} className="flex items-center gap-2 text-sm">
                    <CircleCheck className="h-4 w-4 text-live" />
                    {a}
                  </li>
                ))}
              </ul>
              {selected.id === "google_mail" && user ? (
                <GmailConnect userId={user.id} />
              ) : (
                <>
                  <div className="border-t border-border pt-4">
                    <p className="text-sm text-muted-foreground">
                      {state === "sign-in-needed"
                        ? "A private account is required. This service also needs to be enabled by the app owner before anyone can connect."
                        : "The app owner still needs to configure this service. Signing in does not give Nirvana access to your account."}
                    </p>
                  </div>
                  {state === "sign-in-needed" ? (
                    <Button asChild className="rounded-full">
                      <Link to="/auth">Sign in to Nirvana</Link>
                    </Button>
                  ) : (
                    <Button disabled className="rounded-full">
                      Awaiting service setup
                    </Button>
                  )}
                </>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </Phone>
  );
}
