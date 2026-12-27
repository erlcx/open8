import { useState } from "react";
import { Alert, AlertDescription, AlertTitle, Button, Kbd, Switch } from "@open8/ui";

import { usePttStatus, useSettings } from "./hooks";
import { shell } from "./shell-api";

/**
 * The one-time welcome, shown after the first sign-in on a machine.
 *
 * It exists because two of the shell's defaults are surprising if nobody says them
 * out loud: closing the window keeps Open8 running in the tray, and a *global*
 * keyboard hook is armed by default. On macOS that hook needs Accessibility, and the
 * system prompt used to appear bare, out of nowhere, the first time Radio connected —
 * this asks for it in context, with the reason attached, before anything triggers it.
 */
export function FirstRunPanel({ onDone }: { onDone: () => void }) {
  const settings = useSettings();
  const ptt = usePttStatus();
  const [requested, setRequested] = useState(false);

  const pttEnabled = settings?.pttEnabled ?? true;
  const closeToTray = settings?.closeToTray ?? true;
  const keyLabel = settings?.pttInput.label ?? null;

  // Only worth asking where the OS actually gates it, and only while it's ungranted.
  const needsAccessibility =
    Boolean(ptt?.accessibilityRequired) && !ptt?.accessibilityTrusted && ptt?.hookAvailable !== false;
  const hookUnavailable = ptt?.hookAvailable === false;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 p-6">
      <div className="w-full max-w-md rounded-lg bg-popover p-6">
        <h2 className="text-lg font-bold">Welcome to Open8</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          You can change both of these later in Settings.
        </p>

        <div className="mt-5 space-y-4">
          <label className="flex items-start gap-3" htmlFor="first-run-tray">
            <span className="flex-1 text-sm">
              <span className="font-semibold">Keep running in the tray</span>
              <span className="block text-muted-foreground">
                Closing the window leaves Open8 running so Radio stays connected. Quit from the tray
                to close it fully.
              </span>
            </span>
            <Switch
              id="first-run-tray"
              checked={closeToTray}
              onCheckedChange={(checked) => void shell.setSettings({ closeToTray: checked })}
            />
          </label>

          <label className="flex items-start gap-3" htmlFor="first-run-ptt">
            <span className="flex-1 text-sm">
              <span className="font-semibold">Global push-to-talk</span>
              <span className="block text-muted-foreground">
                {hookUnavailable ? (
                  "This machine can't run the global key hook, so push-to-talk only works while Open8 is focused."
                ) : (
                  <>
                    Hold {keyLabel ? <Kbd>{keyLabel}</Kbd> : "your push-to-talk key"} to transmit,
                    even while you're in the game. Open8 only ever watches what you pick, and only
                    while you're on a channel.
                  </>
                )}
              </span>
            </span>
            <Switch
              id="first-run-ptt"
              checked={pttEnabled}
              disabled={hookUnavailable}
              onCheckedChange={(checked) => void shell.setSettings({ pttEnabled: checked })}
            />
          </label>

          {needsAccessibility && pttEnabled ? (
            <Alert variant="warning">
              <AlertTitle>macOS needs one permission</AlertTitle>
              <AlertDescription className="space-y-2">
                <p>
                  Reading a key while another app is focused needs Accessibility access. Open8 uses
                  it for nothing else.
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={requested}
                  onClick={() => {
                    setRequested(true);
                    shell.requestAccessibility();
                  }}
                >
                  {requested ? "Waiting for macOS…" : "Grant access"}
                </Button>
              </AlertDescription>
            </Alert>
          ) : null}
        </div>

        <div className="mt-6 flex justify-end">
          <Button onClick={onDone}>Get started</Button>
        </div>
      </div>
    </div>
  );
}
