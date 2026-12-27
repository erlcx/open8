import { useEffect, useState } from "react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Kbd,
  Progress,
  Switch
} from "@open8/ui";

import { isTypingKey, type NotificationCategory, type UpdateStatus } from "../shared/contract";
import { useCompactWindow, usePttStatus, useSettings, useUpdateStatus } from "./hooks";
import { shell } from "./shell-api";

const NOTIFICATION_LABELS: Record<NotificationCategory, string> = {
  radio: "Panics and Radio's connection"
};

const NOTIFICATION_DESCRIPTIONS: Record<NotificationCategory, string> = {
  radio: "When someone calls for help, and when your voice connection drops or comes back."
};

export function SettingsPanel({ onClose }: { onClose: () => void }) {
  const settings = useSettings();
  const update = useUpdateStatus();
  const ptt = usePttStatus();
  const compactOpen = useCompactWindow();
  const [capture, setCapture] = useState<
    { state: "idle" } | { state: "capturing" } | { state: "failed"; message: string }
  >({ state: "idle" });

  // Escape cancels a capture rather than closing the dialog under it — with no way
  // out, the old panel left you staring at a disabled button for ten seconds.
  useEffect(() => {
    if (capture.state !== "capturing") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      shell.cancelKeyCapture();
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [capture.state]);

  if (!settings) return null;

  const hookUnavailable = ptt?.hookAvailable === false;
  const needsAccessibility =
    Boolean(ptt?.accessibilityRequired) && !ptt?.accessibilityTrusted && !hookUnavailable;
  const riskyKey = isTypingKey(settings.pttLabel);

  async function rebind() {
    setCapture({ state: "capturing" });
    const result = await shell.startKeyCapture();
    // The three ways a capture ends without a key are no longer one silent `null`.
    switch (result.status) {
      case "captured":
        await shell.setSettings({ pttKeycode: result.keycode, pttLabel: result.label });
        setCapture({ state: "idle" });
        break;
      case "cancelled":
        setCapture({ state: "idle" });
        break;
      case "timeout":
        setCapture({ state: "failed", message: "No key was pressed. The binding is unchanged." });
        break;
      case "unavailable":
        setCapture({
          state: "failed",
          message: "Global push-to-talk isn't available on this machine, so no key can be bound."
        });
        break;
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription>
            These apply to Open8 on this computer only.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6 py-2">
          <Section
            title="Push-to-talk"
            note="A global key, so it works while you're in the game. It's only listening while Radio is connected."
          >
            {hookUnavailable ? (
              <Alert variant="warning">
                <AlertTitle>Global push-to-talk is unavailable</AlertTitle>
                <AlertDescription>
                  Open8 couldn't load the keyboard hook on this machine. Push-to-talk still works
                  while the Open8 window is focused.
                </AlertDescription>
              </Alert>
            ) : null}

            <ToggleRow
              id="settings-ptt"
              label="Listen for the key globally"
              description="Off means push-to-talk only works while Open8 is focused."
              checked={settings.pttEnabled}
              disabled={hookUnavailable}
              onChange={(checked) => void shell.setSettings({ pttEnabled: checked })}
            />

            <div className="flex items-center justify-between gap-4 py-2 text-sm">
              <span className="min-w-0">
                <span className="font-semibold">Key</span>
                <span className="mt-0.5 block text-muted-foreground">
                  Currently <Kbd>{settings.pttLabel ?? "Unbound"}</Kbd>
                </span>
              </span>
              {capture.state === "capturing" ? (
                <span className="flex shrink-0 items-center gap-2">
                  <span className="text-sm text-muted-foreground">Press a key…</span>
                  <Button variant="outline" size="sm" onClick={() => shell.cancelKeyCapture()}>
                    Cancel
                  </Button>
                </span>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={hookUnavailable}
                  onClick={() => void rebind()}
                >
                  Rebind
                </Button>
              )}
            </div>

            {capture.state === "failed" ? (
              <Alert variant="warning">
                <AlertTitle>Nothing was bound</AlertTitle>
                <AlertDescription>{capture.message}</AlertDescription>
              </Alert>
            ) : null}

            {riskyKey && settings.pttEnabled && !hookUnavailable ? (
              <Alert variant="warning">
                <AlertTitle>
                  <Kbd>{settings.pttLabel}</Kbd> is a key you type with
                </AlertTitle>
                <AlertDescription>
                  The key is watched everywhere, so this opens your microphone every time you type
                  it, even in the CMS. A modifier or function key is safer.
                </AlertDescription>
              </Alert>
            ) : null}

            {needsAccessibility && settings.pttEnabled ? (
              <Alert variant="warning">
                <AlertTitle>macOS Accessibility access is needed</AlertTitle>
                <AlertDescription className="space-y-2">
                  <p>
                    Without it the key does nothing while another app is focused.
                  </p>
                  <Button variant="outline" size="sm" onClick={() => shell.requestAccessibility()}>
                    Grant access
                  </Button>
                </AlertDescription>
              </Alert>
            ) : null}
          </Section>

          <Section title="While you play">
            <ToggleRow
              id="settings-compact"
              label="Small radio window over the game"
              description="It stays on top of other windows and never takes the keyboard. A game in exclusive fullscreen hides it, so play borderless or in a window."
              checked={compactOpen}
              onChange={(checked) => shell.setCompactWindow(checked)}
            />
          </Section>

          <Section title="Window and startup">
            <ToggleRow
              id="settings-tray"
              label="Keep Open8 running when the window is closed"
              description="Leaves it in the tray so Radio stays connected. Quit from the tray to close it fully."
              checked={settings.closeToTray}
              onChange={(checked) => void shell.setSettings({ closeToTray: checked })}
            />
            <ToggleRow
              id="settings-startup"
              label="Launch Open8 at login"
              checked={settings.launchAtStartup}
              onChange={(checked) => void shell.setSettings({ launchAtStartup: checked })}
            />
          </Section>

          <Section title="Notifications">
            {(Object.keys(NOTIFICATION_LABELS) as NotificationCategory[]).map((category) => (
              <ToggleRow
                key={category}
                id={`settings-notify-${category}`}
                label={NOTIFICATION_LABELS[category]}
                description={NOTIFICATION_DESCRIPTIONS[category]}
                checked={settings.notifications[category]}
                onChange={(checked) =>
                  void shell.setSettings({
                    notifications: { ...settings.notifications, [category]: checked }
                  })
                }
              />
            ))}
          </Section>

          <Section title="Updates">
            <UpdateRow update={update} />
          </Section>
        </div>

        {shell.version ? (
          <p className="text-xs text-muted-foreground">Open8 {shell.version}</p>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function Section({
  title,
  note,
  children
}: {
  title: string;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <section>
      <h3 className="font-bold">{title}</h3>
      {note ? <p className="mt-1 text-sm text-muted-foreground">{note}</p> : null}
      <div className="mt-2 space-y-2">{children}</div>
    </section>
  );
}

/** A label + Switch row, associated so the whole label is clickable. */
function ToggleRow({
  id,
  label,
  description,
  checked,
  disabled,
  onChange
}: {
  id: string;
  label: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label htmlFor={id} className="flex items-center justify-between gap-4 py-1 text-sm">
      <span className="min-w-0">
        <span className="font-semibold">{label}</span>
        {description ? (
          <span className="mt-0.5 block text-muted-foreground">{description}</span>
        ) : null}
      </span>
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </label>
  );
}

/**
 * Update state as a real state, not a sentence stuffed into a label: a progress bar
 * while downloading and a destructive alert on failure.
 */
function UpdateRow({ update }: { update: UpdateStatus }) {
  if (update.state === "downloading") {
    return (
      <div className="space-y-1.5">
        <p className="text-sm">Downloading update…</p>
        <Progress value={update.percent} />
      </div>
    );
  }

  if (update.state === "error") {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't check for updates</AlertTitle>
        <AlertDescription>{update.message}</AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="flex items-center justify-between gap-4 py-1 text-sm">
      <span className="min-w-0 text-muted-foreground">{describeUpdate(update)}</span>
      {update.state === "downloaded" ? (
        <Button size="sm" onClick={() => shell.quitAndInstall()}>
          Restart and update
        </Button>
      ) : (
        <Button
          variant="outline"
          size="sm"
          // In an unpackaged or unconfigured build the check is a no-op, so the
          // button used to do nothing at all when pressed.
          disabled={update.state === "unavailable" || update.state === "checking"}
          onClick={() => shell.checkForUpdates()}
        >
          Check
        </Button>
      )}
    </div>
  );
}

function describeUpdate(status: UpdateStatus): string {
  switch (status.state) {
    case "idle":
      return "Open8 is up to date.";
    case "unavailable":
      return status.reason;
    case "checking":
      return "Checking for updates…";
    case "available":
      return `Update ${status.version} found. Downloading it now.`;
    case "downloaded":
      return `Update ${status.version} is ready to install.`;
    default:
      return "";
  }
}
