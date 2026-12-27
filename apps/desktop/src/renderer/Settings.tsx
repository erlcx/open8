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

import {
  isTypingKey,
  type InputBinding,
  type NotificationCategory,
  type UpdateStatus
} from "../shared/contract";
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
  if (!settings) return null;

  const hookUnavailable = ptt?.hookAvailable === false;
  const needsAccessibility =
    Boolean(ptt?.accessibilityRequired) && !ptt?.accessibilityTrusted && !hookUnavailable;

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
            title="Keys for the game"
            note="They work while you're in the game, and only while you're on a channel."
          >
            {hookUnavailable ? (
              <Alert variant="warning">
                <AlertTitle>Keys only work while Open8 is in front</AlertTitle>
                <AlertDescription>
                  Open8 can't listen for them on this computer while you're in the game. Push to
                  talk still works with Radio on screen.
                </AlertDescription>
              </Alert>
            ) : null}

            <ToggleRow
              id="settings-ptt"
              label="Listen while you're in the game"
              description="Off means push to talk only works with Radio on screen."
              checked={settings.pttEnabled}
              disabled={hookUnavailable}
              onChange={(checked) => void shell.setSettings({ pttEnabled: checked })}
            />

            <InputRow
              label="Push to talk"
              input={settings.pttInput}
              taken={settings.muteInput}
              disabled={hookUnavailable || !settings.pttEnabled}
              typingNote="This opens your microphone every time you type it, wherever you are."
              onChange={(pttInput) => shell.setSettings({ pttInput })}
            />
            <InputRow
              label="Microphone off and on"
              input={settings.muteInput}
              taken={settings.pttInput}
              disabled={hookUnavailable || !settings.pttEnabled}
              typingNote="This turns your microphone off or on every time you type it, wherever you are."
              onChange={(muteInput) => shell.setSettings({ muteInput })}
              onClear={() => shell.setSettings({ muteInput: null })}
            />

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

/** Pick a key or mouse button by pressing it, anywhere on the computer. */
function InputRow({
  label,
  input,
  taken,
  disabled,
  typingNote,
  onChange,
  onClear
}: {
  label: string;
  input: InputBinding | null;
  /** In use for something else. */
  taken: InputBinding | null;
  disabled: boolean;
  /** What goes wrong with a key people type with. */
  typingNote: string;
  onChange: (input: InputBinding) => Promise<unknown>;
  onClear?: () => Promise<unknown>;
}) {
  const [capturing, setCapturing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  // Escape cancels this rather than closing the dialog under it.
  useEffect(() => {
    if (!capturing) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      shell.cancelInputCapture();
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [capturing]);

  async function change() {
    setProblem(null);
    setCapturing(true);
    const result = await shell.startInputCapture();
    setCapturing(false);
    switch (result.status) {
      case "captured":
        // The hook hears Escape too, sometimes before this window does.
        if (result.input.label === "Escape") return;
        if (result.input.device === taken?.device && result.input.code === taken.code) {
          setProblem(`${result.input.label} is in use already. Pick another one.`);
          return;
        }
        await onChange(result.input);
        return;
      case "refused":
        setProblem("The right mouse button has a job in the game. Pick another one.");
        return;
      case "timeout":
        setProblem("Nothing was pressed, so nothing changed.");
        return;
      case "unavailable":
        setProblem("Open8 can't listen for keys on this computer.");
        return;
      case "cancelled":
        return;
    }
  }

  return (
    <div className="py-1 text-sm">
      <div className="flex min-h-9 items-center gap-3">
        <span className="min-w-0 flex-1 font-semibold">{label}</span>
        {capturing ? (
          <>
            <span className="text-muted-foreground">Press a key or mouse button</span>
            <Button variant="outline" size="sm" onClick={() => shell.cancelInputCapture()}>
              Cancel
            </Button>
          </>
        ) : (
          <>
            {input ? <Kbd>{input.label}</Kbd> : <span className="text-muted-foreground">None</span>}
            {input && onClear ? (
              <Button variant="ghost" size="sm" onClick={() => void onClear()}>
                Remove
              </Button>
            ) : null}
            <Button variant="outline" size="sm" disabled={disabled} onClick={() => void change()}>
              Change
            </Button>
          </>
        )}
      </div>
      {problem ? (
        <p role="alert" className="mt-1 text-destructive">
          {problem}
        </p>
      ) : null}
      {isTypingKey(input) && !disabled ? (
        <p className="mt-1 text-warning">
          {typingNote} A mouse button, Ctrl or a function key is safer.
        </p>
      ) : null}
    </div>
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
