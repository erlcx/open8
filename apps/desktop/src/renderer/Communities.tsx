import { useState, type FormEvent } from "react";
import { Check, ChevronDown, Plus, Trash2 } from "lucide-react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  CommunityCrest,
  Field,
  FieldControl,
  FieldLabel,
  Input
} from "@open8/ui";

import type { SavedServer } from "../shared/contract";
import { open8LogoUrl } from "./branding";
import { useServers } from "./hooks";
import { useOverlay } from "./overlay";
import { shell } from "./shell-api";

/** A community's name, or its address until it's set up. */
export function communityName(server: SavedServer): string {
  return server.branding?.name ?? hostOf(server);
}

function hostOf(server: SavedServer): string {
  return new URL(server.url).host;
}

/** The open community in the titlebar, with the others saved here one click away. */
export function CommunityMenu() {
  const { saved, active } = useServers();
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  useOverlay(open || adding);

  if (!active) return null;

  return (
    <>
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className="app-region-none min-w-0 gap-2 px-2">
            <CommunityCrest name={communityName(active)} logoUrl={active.branding?.logoUrl} className="size-5 rounded-sm text-xs" />
            <span className="max-w-48 truncate font-semibold max-sm:sr-only">{communityName(active)}</span>
            <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-64">
          <div className="max-h-80 overflow-y-auto">
            {saved.map((server) => (
              <DropdownMenuItem key={server.url} onSelect={() =>
                  server.url === active.url ? shell.goHome() : shell.openServer(server.url)
                }>
                <CommunityCrest name={communityName(server)} logoUrl={server.branding?.logoUrl} />
                <span className="min-w-0 flex-1">
                  <span className="block max-w-56 truncate font-semibold">
                    {communityName(server)}
                  </span>
                  <span className="block max-w-56 truncate text-muted-foreground">
                    {hostOf(server)}
                  </span>
                </span>
                {server.url === active.url ? <Check aria-label="Open" /> : null}
              </DropdownMenuItem>
            ))}
          </div>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setAdding(true)}>
            <Plus aria-hidden />
            Add community
          </DropdownMenuItem>
          <DropdownMenuItem destructive onSelect={() => shell.removeServer(active.url)}>
            <Trash2 aria-hidden />
            <span className="max-w-56 truncate">Remove {communityName(active)}</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Add community</DialogTitle>
            <DialogDescription>You stay signed in to the ones you already have.</DialogDescription>
          </DialogHeader>
          <AddCommunityForm onAdded={() => setAdding(false)} />
        </DialogContent>
      </Dialog>
    </>
  );
}

/** The first thing a new install shows: there's nothing to sign in to yet. */
export function WelcomeScreen() {
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-8">
      <div className="w-full max-w-sm">
        <img src={open8LogoUrl} alt="Open8" className="h-8 w-auto" />
        <h1 className="mt-6 text-2xl font-bold leading-[30px]">Add your community</h1>
        <p className="mb-6 mt-1 text-muted-foreground">
          Use the address you open in your browser. Your staff can tell you what it is.
        </p>
        <AddCommunityForm />
      </div>
    </div>
  );
}

function AddCommunityForm({ onAdded }: { onAdded?: () => void }) {
  const [address, setAddress] = useState("");
  const [error, setError] = useState<string>();
  const [checking, setChecking] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(undefined);
    setChecking(true);
    const result = await shell.addServer(address);
    setChecking(false);
    if (result.ok) onAdded?.();
    else setError(result.error);
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} noValidate className="space-y-4">
      <Field required error={error}>
        <FieldLabel>Address</FieldLabel>
        <FieldControl>
          <Input
            value={address}
            onChange={(event) => {
              setAddress(event.target.value);
              setError(undefined);
            }}
            placeholder="cad.example.com"
            autoComplete="off"
            spellCheck={false}
            disabled={checking}
            autoFocus
          />
        </FieldControl>
      </Field>
      <Button type="submit" className="w-full" loading={checking} disabled={!address.trim()}>
        Continue
      </Button>
    </form>
  );
}
