import { useState } from "react";
import { Keyboard, PanelTop, ShieldCheck } from "lucide-react";
import { Button, Kbd, Switch } from "@openten8/ui";

import { usePttStatus, useSettings } from "./hooks";
import { shell } from "./shell-api";

/**
 * The one-time welcome, shown after the first sign-in on a machine.
 *
 * It exists because two of the shell's defaults are surprising if nobody says them
 * out loud: closing the window keeps OpenTen8 running in the tray, and a *global*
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
  const keyLabel = settings?.pttLabel ?? null;

  // Only worth asking where the OS actually gates it, and only while it's ungranted.
  const needsAccessibility =
    Boolean(ptt?.accessibilityRequired) && !ptt?.accessibilityTrusted && ptt?.hookAvailable !== false;
  const hookUnavailable = ptt?.hookAvailable === false;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 p-6 backdrop-blur">
      <div className="w-full max-w-md border border-border bg-card p-6 shadow-lg">
        <h2 className="text-lg font-semibold tracking-heading">Welcome to OpenTen8</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Two things worth knowing before you start. You can change both later in Settings.
        </p>

        <div className="mt-5 space-y-4">
          <label className="flex items-start gap-3" htmlFor="first-run-tray">
            <PanelTop className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className="flex-1 text-sm">
              <span className="font-medium">Keep running in the tray</span>
              <span className="block text-muted-foreground">
                Closing the window leaves OpenTen8 running so Radio stays connected. Quit from the tray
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
            <Keyboard className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className="flex-1 text-sm">
              <span className="font-medium">Global push-to-talk</span>
              <span className="block text-muted-foreground">
                {hookUnavailable ? (
                  "This machine can't run the global key hook, so push-to-talk only works while OpenTen8 is focused."
                ) : (
                  <>
                    Hold {keyLabel ? <Kbd>{keyLabel}</Kbd> : "your push-to-talk key"} to transmit,
                    even while you're in the game. OpenTen8 only ever watches that one key, and only
                    while Radio is connected.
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
            <div className="flex items-start gap-3 border-l-2 border-l-warning bg-card p-3">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
              <div className="flex-1 space-y-2 text-sm">
                <p className="font-medium">macOS needs one permission</p>
                <p className="text-muted-foreground">
                  Reading a key while another app is focused requires Accessibility access. macOS
                  will ask next — it's the only reason OpenTen8 needs it.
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
              </div>
            </div>
          ) : null}
        </div>

        <div className="mt-6 flex justify-end">
          <Button onClick={onDone}>Get started</Button>
        </div>
      </div>
    </div>
  );
}
