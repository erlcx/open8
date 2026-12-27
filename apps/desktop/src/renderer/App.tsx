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
  WifiOff,
  X
} from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Avatar,
  AvatarFallback,
  AvatarImage,
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  ErrorState,
  IconButton,
  SegmentedControl,
  SegmentedControlItem,
  Spinner,
  StatusDot,
  applyAccentColor
} from "@openten8/ui";
import { BrandingContext, LoginPage } from "@openten8/app-shell";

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
import { productIconUrls, openTen8LogoUrl } from "./branding";

const PRODUCT_LABEL: Record<ProductId, string> = { cms: "CMS", cad: "CAD", radio: "Radio" };
const TAGLINE =
  "Run your ER:LC community from one desktop app — CMS, CAD and Radio, signed in once.";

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
          Loading OpenTen8…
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
function TitleBar({ children, onHome }: { children?: React.ReactNode; onHome?: () => void }) {
  return (
    <div
      className={`app-region-drag flex h-11 shrink-0 select-none items-center gap-3 border-b border-border bg-background pr-3 ${
        isMac ? "pl-20" : "pl-3"
      }`}
    >
      <div className="flex items-center gap-2">
        {onHome ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={onHome}
            title="CMS overview"
            className="app-region-none px-1.5"
          >
            <img src={openTen8LogoUrl} alt="Home" className="h-5 w-auto" />
          </Button>
        ) : (
          <img src={openTen8LogoUrl} alt="OpenTen8" className="h-5 w-auto" />
        )}
      </div>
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
        className="hover:bg-destructive hover:text-destructive-foreground"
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
 * and gets the same copy, brand backdrop and legal footer as the web apps.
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
            logoUrl={openTen8LogoUrl}
            devLoginEnabled={shell.devLoginEnabled}
            className="h-full"
            error={error}
            busy={robloxSubmitting}
            devBusy={developerSubmitting}
            onRobloxLogin={() => shell.login()}
            onDevLogin={(id, username) => void shell.devLogin(id, username)}
          >
            {robloxSubmitting ? (
              <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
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
          className="max-w-md border-0"
          icon={<WifiOff aria-hidden />}
          title={`Can't reach ${active ? communityName(active) : "OpenTen8"}`}
          description="Check your connection. Your session is still here — nothing has been signed out."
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
  // Retint the chrome's `--info` to whichever product is on screen, so the titlebar
  // accent never contradicts the view sitting directly beneath it (see styles.css).
  useEffect(() => {
    document.documentElement.dataset.product = active;
  }, [active]);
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
        <TitleBar onHome={() => shell.goHome()}>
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
                    ? `Your ranks don't grant ${PRODUCT_LABEL[id]} access.`
                    : undefined
                }
              >
                <span className="flex items-center gap-1.5">
                  <img src={productIconUrls[id]} alt="" className="size-4" aria-hidden />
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

        {radio.connected ? <StatusStrip /> : null}

        {accessibilityBlocked ? (
          <Alert variant="warning" className="rounded-none border-x-0 border-t-0 px-3 py-2">
            <AlertTitle>Push-to-talk needs Accessibility access</AlertTitle>
            <AlertDescription className="flex flex-wrap items-center gap-3">
              <span>
                macOS blocks the global key hook until OpenTen8 is trusted, so{" "}
                {settings?.pttLabel ?? "your key"} does nothing while another app is focused.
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
            className="max-w-md border-0"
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
        Restart to update
      </Button>
    );
  }
  if (update.state === "available" || update.state === "downloading") {
    return (
      <Button variant="ghost" size="sm" className="app-region-none" onClick={onOpenSettings}>
        <Download aria-hidden />
        {update.state === "downloading" ? `Downloading ${update.percent}%` : "Update available"}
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
        Update failed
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
  const initials = user.name.slice(0, 2).toUpperCase();
  const [open, setOpen] = useState(false);
  useOverlay(open);
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="gap-2 px-2">
          <Avatar className="size-6">
            <AvatarImage src={user.image ?? undefined} alt="" />
            <AvatarFallback>{initials}</AvatarFallback>
          </Avatar>
          <span className="max-w-36 truncate">{user.name}</span>
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-56">
        <DropdownMenuLabel>
          <div className="flex flex-col">
            <span className="truncate font-medium">{user.name}</span>
            {user.username ? (
              <span className="truncate text-xs font-normal text-muted-foreground">
                @{user.username}
              </span>
            ) : null}
            {user.email ? (
              <span className="truncate text-xs font-normal text-muted-foreground">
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
          OpenTen8 {shell.version}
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

/** The always-visible Radio status strip — a projection of the one Radio renderer. */
function StatusStrip() {
  const radio = useRadio();
  const status = connectionPresentation(radio.connectionState);
  return (
    <div
      className={`flex shrink-0 items-center gap-3 border-b bg-card px-3 py-1.5 transition-colors ${
        radio.transmitting ? "border-info" : "border-border"
      }`}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <StatusDot tone={status.tone} size="lg" pulse={status.pulse} aria-hidden />
        <div className="min-w-0">
          <p className="flex items-center gap-2 truncate text-sm font-medium">
            {radio.callsign ?? "Connected"}
            {radio.transmitting ? <Badge variant="info">On air</Badge> : null}
            {!radio.canSpeak ? <Badge variant="neutral">Listen only</Badge> : null}
          </p>
          <p className="truncate text-xs text-muted-foreground">
            {status.label}
            {radio.channelName ? ` · ${radio.channelName}` : ""}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-1.5">
        {/* A listen-only member has no microphone in the channel to mute. */}
        {radio.canSpeak ? (
          <Button
            variant={radio.muted ? "secondary" : "outline"}
            size="sm"
            onClick={() => shell.radioCommand({ type: "toggle-mute" })}
          >
            {radio.muted ? "Unmute" : "Mute"}
          </Button>
        ) : null}
        <Button
          variant={radio.deafened ? "secondary" : "outline"}
          size="sm"
          onClick={() => shell.radioCommand({ type: "toggle-deafen" })}
        >
          {radio.deafened ? "Undeafen" : "Deafen"}
        </Button>
        <Button variant="outline" size="sm" onClick={() => shell.setActiveProduct("radio")}>
          Open Radio
        </Button>
      </div>
    </div>
  );
}
