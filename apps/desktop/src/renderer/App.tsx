import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  Copy,
  Download,
  LogOut,
  Minus,
  RefreshCw,
  Settings as SettingsIcon,
  Square,
  TriangleAlert,
  UserCog,
  X
} from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  DropdownMenu,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  ErrorState,
  IconButton,
  PersonAvatar,
  SegmentedControl,
  SegmentedControlItem,
  Spinner,
  StatusDot,
  applyAccentColor,
  cn
} from "@open8/ui";
import { BrandingContext, LoginPage } from "@open8/app-shell";

import {
  PRODUCT_IDS,
  type AuthState,
  type ProductId,
  type ShellCommunity,
  type ShellUser,
  type UpdateStatus
} from "../shared/contract";
import { CommunityMenu, WelcomeScreen, communityName } from "./Communities";
import { connectionPresentation } from "./connection-status";
import { FirstRunPanel } from "./FirstRun";
import {
  useActiveProduct,
  useAuth,
  useCompactWindow,
  useCommunity,
  useFirstRun,
  usePttStatus,
  useRadio,
  useServers,
  useSettings,
  useUpdateStatus,
  useViewError,
  useWindowMaximized
} from "./hooks";
import { SettingsPanel } from "./Settings";
import { shell } from "./shell-api";
import { useOverlay, useReportedBarHeight } from "./overlay";
import { open8LogoUrl } from "./branding";

const PRODUCT_LABEL: Record<ProductId, string> = { cms: "CMS", cad: "CAD", radio: "Radio" };
const TAGLINE = "Sign in once for the CMS, CAD and Radio.";

const isMac = shell.platform === "darwin";

export function App() {
  const auth = useAuth();
  const { active } = useServers();
  const accentColor = active?.branding?.accentColor ?? null;
  useEffect(() => applyAccentColor(accentColor), [accentColor]);

  if (auth.status === "loading") {
    return (
      <div className="flex h-full flex-col bg-background text-foreground">
        <TitleBar />
        <div className="flex flex-1 items-center justify-center gap-2 text-sm text-muted-foreground">
          <Spinner size="sm" />
          Loading…
        </div>
      </div>
    );
  }
  if (auth.status === "no-community") {
    return (
      <div className="flex h-full flex-col bg-background text-foreground">
        <TitleBar />
        <WelcomeScreen />
      </div>
    );
  }
  if (auth.status === "unreachable") return <OfflineScreen />;
  if (auth.status !== "logged-in") return <LoginScreen auth={auth} />;
  return <Chrome user={auth.user} />;
}

/**
 * The frameless-window titlebar: the WHOLE bar is the drag region; every
 * interactive control opts back out individually. macOS keeps its native traffic
 * lights top-left (the window uses `hiddenInset`), so the bar pads past them and
 * renders no custom controls; Windows/Linux get the chrome's own controls.
 */
function TitleBar({ children }: { children?: React.ReactNode }) {
  const { active } = useServers();
  return (
    <div
      className={`app-region-drag flex h-11 shrink-0 select-none items-center gap-3 bg-card pr-3 ${
        isMac ? "pl-20" : "pl-3"
      }`}
    >
      {/* The community's own crest takes this place as soon as there is one. */}
      {active ? null : <img src={open8LogoUrl} alt="Open8" className="h-5 w-auto" />}
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <CommunityMenu />
        {children}
      </div>
      {isMac ? null : <WindowControls />}
    </div>
  );
}

function WindowControls() {
  const maximized = useWindowMaximized();
  return (
    <div className="app-region-none flex items-center gap-1">
      <IconButton variant="ghost" size="sm" label="Minimize" onClick={() => shell.minimize()}>
        <Minus />
      </IconButton>
      <IconButton
        variant="ghost"
        size="sm"
        label={maximized ? "Restore" : "Maximize"}
        onClick={() => shell.maximizeToggle()}
      >
        {maximized ? <Copy /> : <Square />}
      </IconButton>
      <IconButton
        variant="ghost"
        size="sm"
        label="Close"
        className="hover:bg-destructive-solid hover:text-destructive-foreground"
        onClick={() => shell.close()}
      >
        <X className="!size-5" />
      </IconButton>
    </div>
  );
}

/**
 * Sign-in. This is the suite's shared LoginPage, not a copy: the desktop passes its
 * own IPC handlers (login runs in the system browser and returns over a deep link)
 * and gets the same copy and branding as the web apps.
 */
function LoginScreen({ auth }: { auth: AuthState }) {
  const { active } = useServers();
  const loggingIn = auth.status === "logging-in";
  const robloxSubmitting = loggingIn && auth.method === "roblox";
  const developerSubmitting = loggingIn && auth.method === "developer";
  const error = auth.status === "logged-out" ? auth.error ?? null : null;

  return (
    <div className="flex h-full flex-col bg-background text-foreground">
      <TitleBar />
      <div className="min-h-0 flex-1 overflow-auto">
        <BrandingContext.Provider value={active?.branding ?? null}>
          <LoginPage
            tagline={TAGLINE}
            logoUrl={open8LogoUrl}
            devLoginEnabled={shell.devLoginEnabled}
            className="h-full"
            error={error}
            busy={robloxSubmitting}
            devBusy={developerSubmitting}
            onRobloxLogin={() => shell.login()}
            onDevLogin={(id, username) => void shell.devLogin(id, username)}
          >
            {robloxSubmitting ? (
              <div className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
                <span>Finish signing in through your browser.</span>
                <Button variant="ghost" size="sm" onClick={() => shell.cancelLogin()}>
                  Cancel
                </Button>
              </div>
            ) : null}
          </LoginPage>
        </BrandingContext.Provider>
      </div>
    </div>
  );
}

/**
 * Offline, not signed out. Showing the sign-in screen here offered the one action
 * that could not work: opening a browser at an auth service the app just failed to
 * reach.
 */
function OfflineScreen() {
  const { active } = useServers();
  const [retrying, setRetrying] = useState(false);
  return (
    <div className="flex h-full flex-col bg-background text-foreground">
      <TitleBar />
      <div className="flex min-h-0 flex-1 items-center justify-center p-8">
        <ErrorState
          className="max-w-md"
          title={`Can't reach ${active ? communityName(active) : "Open8"}`}
          description="Check your connection. You're still signed in."
          retryLabel={retrying ? "Retrying…" : "Retry"}
          onRetry={() => {
            setRetrying(true);
            void shell.retryAuth().finally(() => setRetrying(false));
          }}
        />
      </div>
    </div>
  );
}

function Chrome({ user }: { user: ShellUser }) {
  const active = useActiveProduct();
  const radio = useRadio();
  const settings = useSettings();
  const ptt = usePttStatus();
  const update = useUpdateStatus();
  const viewError = useViewError();
  const community = useCommunity();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const firstRun = useFirstRun(true);
  const barRef = useRef<HTMLDivElement>(null);

  // The tray and the macOS menu bar both open settings; the dialog lives here.
  useEffect(() => shell.onOpenSettings(() => setSettingsOpen(true)), []);
  // Dialogs overflow the titlebar-sized chrome view — grow it while one is open.
  useOverlay(settingsOpen || firstRun.show);
  // The product views sit directly below this bar; main lays them out from its
  // measured height rather than a constant that can fall out of step with the CSS.
  useReportedBarHeight(barRef);

  // A permission the user genuinely doesn't have on macOS silently kills the global
  // key hook; the chrome is the only place that can say so.
  const accessibilityBlocked = Boolean(
    settings?.pttEnabled && ptt?.accessibilityRequired && !ptt.accessibilityTrusted
  );

  return (
    <div className="flex h-full flex-col text-foreground">
      <div ref={barRef} className="shrink-0">
        <TitleBar>
          <SegmentedControl
            className="app-region-none p-0.5"
            value={active}
            onValueChange={(value) => value && shell.setActiveProduct(value as ProductId)}
          >
            {PRODUCT_IDS.filter((id) => !isProductOff(id, community)).map((id) => (
              <SegmentedControlItem
                key={id}
                value={id}
                disabled={isProductLocked(id, community)}
                title={
                  isProductLocked(id, community)
                    ? `None of your ranks can use the ${PRODUCT_LABEL[id]}.`
                    : undefined
                }
              >
                <span className="flex items-center gap-1.5">
                  {PRODUCT_LABEL[id]}
                  {id === "radio" && radio.connected ? (
                    <>
                      <StatusDot
                        tone="online"
                        size="sm"
                        pulse={radio.transmitting}
                        aria-hidden
                      />
                      <span className="sr-only">
                        {connectionPresentation(radio.connectionState).label}
                      </span>
                    </>
                  ) : null}
                </span>
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
          <div className="app-region-none ml-auto flex items-center gap-1">
            <UpdateBadge update={update} onOpenSettings={() => setSettingsOpen(true)} />
            <AccountMenu user={user} onOpenSettings={() => setSettingsOpen(true)} />
          </div>
        </TitleBar>

        {radio.connected && active !== "radio" ? <StatusStrip /> : null}

        {accessibilityBlocked ? (
          <Alert variant="warning" className="rounded-none px-4 py-2">
            <AlertTitle>Push-to-talk needs Accessibility access</AlertTitle>
            <AlertDescription className="flex flex-wrap items-center gap-3">
              <span>
                macOS blocks the global key hook until Open8 is trusted, so{" "}
                {settings?.pttInput.label ?? "your key"} does nothing while another app is focused.
              </span>
              <Button
                variant="outline"
                size="sm"
                className="app-region-none"
                onClick={() => shell.requestAccessibility()}
              >
                Open System Settings
              </Button>
            </AlertDescription>
          </Alert>
        ) : null}
      </div>

      {viewError ? (
        <div className="flex min-h-0 flex-1 items-center justify-center bg-background p-8">
          <ErrorState
            className="max-w-md"
            title={`${PRODUCT_LABEL[viewError.product]} didn't load`}
            description={viewError.message}
            retryLabel="Reload"
            onRetry={() => shell.reloadView()}
          />
        </div>
      ) : null}

      {settingsOpen ? <SettingsPanel onClose={() => setSettingsOpen(false)} /> : null}
      {firstRun.show ? <FirstRunPanel onDone={firstRun.dismiss} /> : null}
    </div>
  );
}

function isProductOff(id: ProductId, community: ShellCommunity | null): boolean {
  if (id === "cad") return community?.cadEnabled === false;
  if (id === "radio") return community?.radioEnabled === false;
  return false;
}

/** CAD and Radio are gated by rank; the CMS is open to every member. */
function isProductLocked(id: ProductId, community: ShellCommunity | null): boolean {
  if (!community) return false;
  if (id === "cad") return !community.canAccessCad;
  if (id === "radio") return !community.canAccessRadio;
  return false;
}

/** Titlebar entry point for updates — the only place they were visible was settings. */
function UpdateBadge({
  update,
  onOpenSettings
}: {
  update: UpdateStatus;
  onOpenSettings: () => void;
}) {
  if (update.state === "downloaded") {
    return (
      <Button size="sm" className="app-region-none" onClick={() => shell.quitAndInstall()}>
        <Download aria-hidden />
        <span className="max-sm:sr-only">Restart to update</span>
      </Button>
    );
  }
  if (update.state === "available" || update.state === "downloading") {
    return (
      <Button variant="ghost" size="sm" className="app-region-none" onClick={onOpenSettings}>
        <Download aria-hidden />
        <span className="max-sm:sr-only">
          {update.state === "downloading" ? `Downloading ${update.percent}%` : "Update available"}
        </span>
      </Button>
    );
  }
  if (update.state === "error") {
    return (
      <Button
        variant="ghost"
        size="sm"
        className="app-region-none text-destructive hover:text-destructive"
        onClick={onOpenSettings}
      >
        <TriangleAlert aria-hidden />
        <span className="max-sm:sr-only">Update failed</span>
      </Button>
    );
  }
  return null;
}

/** Avatar + name; identity, account settings, settings and sign-out live here. */
function AccountMenu({
  user,
  onOpenSettings
}: {
  user: ShellUser;
  onOpenSettings: () => void;
}) {
  const [open, setOpen] = useState(false);
  useOverlay(open);
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="gap-2 px-2">
          <PersonAvatar name={user.name} src={user.image} size="sm" />
          <span className="max-w-36 truncate max-sm:sr-only">{user.name}</span>
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-56">
        <DropdownMenuLabel>
          <div className="flex flex-col">
            <span className="truncate font-semibold text-foreground">{user.name}</span>
            {user.username ? (
              <span className="truncate font-normal text-muted-foreground">
                @{user.username}
              </span>
            ) : null}
            {user.email ? (
              <span className="truncate font-normal text-muted-foreground">
                {user.email}
              </span>
            ) : null}
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => shell.openAccountSettings()}>
          <UserCog className="size-4" aria-hidden />
          Account settings
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onOpenSettings}>
          <SettingsIcon className="size-4" aria-hidden />
          App settings
        </DropdownMenuItem>
        {/* Windows and Linux run a frameless window with no menu bar, so this is the
            only escape hatch for a wedged view — and the only place a tester can
            read the build they are running. */}
        <DropdownMenuItem onSelect={() => shell.reloadView()}>
          <RefreshCw className="size-4" aria-hidden />
          Reload view
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
          Open8 {shell.version}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem destructive onSelect={() => void shell.logout()}>
          <LogOut className="size-4" aria-hidden />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** What's happening on the radio, while another product is on screen. */
function StatusStrip() {
  const radio = useRadio();
  const compactOpen = useCompactWindow();
  const { talk } = radio;
  const onAir = talk.state === "on-air";
  return (
    <div
      className={cn(
        "flex h-10 shrink-0 items-center gap-2 pl-1.5 pr-3 text-sm",
        onAir ? "bg-success-solid text-success-solid-foreground" : "bg-secondary"
      )}
    >
      <button
        type="button"
        title="Open Radio"
        onClick={() => shell.setActiveProduct("radio")}
        className="flex min-w-0 flex-1 items-baseline gap-2.5 rounded px-2.5 py-1 text-left outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="shrink-0 font-semibold">{radio.channelName ?? "Radio"}</span>
        <span className={cn("truncate", !onAir && talk.state !== "talking" && "text-muted-foreground")}>
          {talk.state !== "talking"
            ? talk.title
            : talk.elsewhere
              ? `${talk.title} is talking on ${talk.elsewhere}`
              : `${talk.title} is talking`}
        </span>
        {radio.elsewhere ? (
          <span className={cn("shrink-0", !onAir && !radio.elsewhere.talking && "text-muted-foreground")}>
            {radio.elsewhere.text}
          </span>
        ) : null}
      </button>
      {/* A listen-only member has no microphone in the channel to mute. */}
      {radio.canSpeak ? (
        <Button
          variant="ghost"
          size="xs"
          className="text-inherit"
          onClick={() => shell.radioCommand({ type: "toggle-mute" })}
        >
          {radio.muted ? "Unmute" : "Mute"}
        </Button>
      ) : null}
      <Button
        variant="ghost"
        size="xs"
        className="text-inherit"
        aria-pressed={compactOpen}
        title="Stays on top of the game, unless the game is in exclusive fullscreen."
        onClick={() => shell.setCompactWindow(!compactOpen)}
      >
        {compactOpen ? "Hide small window" : "Small window"}
      </Button>
    </div>
  );
}
