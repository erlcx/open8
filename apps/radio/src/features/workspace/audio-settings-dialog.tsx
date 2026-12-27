import { useEffect, useRef, useState } from "react";
import { Volume2 } from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldDescription,
  FieldLabel,
  Kbd,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch
} from "@open8/ui";

import { Slider } from "../../components/slider";
import { updateSettings, useRadioSettings } from "../../lib/settings";
import { getDesktopBridge } from "../../lib/desktop";
import { formatKeyCode, mouseInput } from "../../lib/keys";
import { playStartTone } from "../../lib/voice/tones";

const SYSTEM_DEFAULT = "__default__";

interface AudioSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Device selection, mic test, volumes, PTT key, and tones — all persisted locally. */
export function AudioSettingsDialog({ open, onOpenChange }: AudioSettingsDialogProps) {
  const settings = useRadioSettings();
  const [inputs, setInputs] = useState<MediaDeviceInfo[]>([]);
  const [outputs, setOutputs] = useState<MediaDeviceInfo[]>([]);
  const [permissionError, setPermissionError] = useState<string | null>(null);
  const supportsOutputChoice = typeof HTMLMediaElement !== "undefined" && "setSinkId" in HTMLMediaElement.prototype;

  // Request mic permission once (for device labels + the test), then enumerate.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((track) => track.stop());
        const devices = await navigator.mediaDevices.enumerateDevices();
        if (cancelled) return;
        setInputs(devices.filter((device) => device.kind === "audioinput"));
        setOutputs(devices.filter((device) => device.kind === "audiooutput"));
        setPermissionError(null);
      } catch {
        if (!cancelled) setPermissionError("Microphone access is blocked. Allow it to pick a device or test your mic.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Audio settings</DialogTitle>
          <DialogDescription>These settings are saved on this device.</DialogDescription>
        </DialogHeader>

        <div className="space-y-5 py-2">
          {permissionError ? (
            <Alert variant="destructive">
              <AlertTitle>Microphone access is blocked</AlertTitle>
              <AlertDescription>
                Allow it in your browser's site settings to pick a device or test your mic.
              </AlertDescription>
            </Alert>
          ) : null}

          <Field>
            <FieldLabel>Microphone</FieldLabel>
            <Select
              value={settings.inputDeviceId || SYSTEM_DEFAULT}
              onValueChange={(value) => updateSettings({ inputDeviceId: value === SYSTEM_DEFAULT ? "" : value })}
            >
              <SelectTrigger>
                <SelectValue placeholder="System default" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={SYSTEM_DEFAULT}>System default</SelectItem>
                {inputs.map((device) => (
                  <SelectItem key={device.deviceId} value={device.deviceId}>
                    {device.label || "Microphone"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <MicTest deviceId={settings.inputDeviceId} active={open} />

          <Field>
            <FieldLabel>Speaker</FieldLabel>
            <Select
              value={settings.outputDeviceId || SYSTEM_DEFAULT}
              onValueChange={(value) => updateSettings({ outputDeviceId: value === SYSTEM_DEFAULT ? "" : value })}
              disabled={!supportsOutputChoice}
            >
              <SelectTrigger>
                <SelectValue placeholder="System default" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={SYSTEM_DEFAULT}>System default</SelectItem>
                {outputs.map((device) => (
                  <SelectItem key={device.deviceId} value={device.deviceId}>
                    {device.label || "Speaker"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {!supportsOutputChoice ? (
              <FieldDescription>This browser always uses the system default speaker.</FieldDescription>
            ) : null}
            <div className="mt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => playStartTone()}>
                <Volume2 aria-hidden />
                Play a test tone
              </Button>
            </div>
          </Field>

          <Slider
            label="Master volume"
            valueLabel={`${Math.round(settings.masterVolume * 100)}%`}
            value={settings.masterVolume}
            onChange={(value) => updateSettings({ masterVolume: value })}
          />

          <InputField
            label="Push to talk"
            input={settings.pttKey}
            taken={settings.muteKey}
            onChange={(pttKey) => updateSettings({ pttKey })}
            description="Hold it to talk. In a browser it only works while the Radio tab is in front. With the desktop app it works while you're in the game."
          />

          {/* The desktop app has its own, which works in the game too. */}
          {getDesktopBridge() ? null : (
            <InputField
              label="Turn your microphone off and on"
              input={settings.muteKey}
              taken={settings.pttKey}
              onChange={(muteKey) => updateSettings({ muteKey })}
              onClear={() => updateSettings({ muteKey: null })}
              description="Press it once. You hear a tone going down for off and up for on."
            />
          )}

          <label className="flex items-center justify-between gap-4">
            <span className="text-sm">
              <span className="font-medium">Transmit tones</span>
              <span className="block text-muted-foreground">A short beep when you start and stop talking, and shortly before you're cut off.</span>
            </span>
            <Switch checked={settings.tonesEnabled} onCheckedChange={(checked) => updateSettings({ tonesEnabled: checked })} />
          </label>
        </div>

        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A live input-level meter for the selected mic (the "mic test"). */
function MicTest({ deviceId, active }: { deviceId: string; active: boolean }) {
  const [level, setLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (!active) return;
    let stream: MediaStream | null = null;
    let context: AudioContext | null = null;
    let cancelled = false;

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: deviceId ? { deviceId: { exact: deviceId } } : true
        });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        context = new AudioContext();
        const source = context.createMediaStreamSource(stream);
        const analyser = context.createAnalyser();
        analyser.fftSize = 512;
        source.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);

        const tick = () => {
          analyser.getByteTimeDomainData(data);
          let sum = 0;
          for (const sample of data) {
            const value = (sample - 128) / 128;
            sum += value * value;
          }
          const rms = Math.sqrt(sum / data.length);
          // Scale to a lively 0–1 meter.
          setLevel(Math.min(1, rms * 2.5));
          rafRef.current = requestAnimationFrame(tick);
        };
        tick();
        setError(null);
      } catch {
        if (!cancelled) setError("Couldn't open this microphone.");
      }
    })();

    return () => {
      cancelled = true;
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      stream?.getTracks().forEach((track) => track.stop());
      void context?.close();
      setLevel(0);
    };
  }, [deviceId, active]);

  return (
    <div>
      <p className="mb-1 text-xs text-muted-foreground">Mic test: talk and the bar should move.</p>
      <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
        <div
          className="h-full rounded-full bg-success transition-[width] duration-75"
          style={{ width: `${Math.round(level * 100)}%` }}
        />
      </div>
      {error ? <p className="mt-1 text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

/** Pick a key or mouse button by pressing it. */
function InputField({
  label,
  description,
  input,
  taken,
  onChange,
  onClear
}: {
  label: string;
  description: string;
  input: string | null;
  /** In use for something else. */
  taken: string | null;
  onChange: (input: string) => void;
  onClear?: () => void;
}) {
  const [listening, setListening] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);

  // Through a ref, because the press being picked can also start talking and render this again,
  // and listeners replaced in the middle of an event miss it.
  const latest = useRef({ taken, onChange });
  latest.current = { taken, onChange };

  useEffect(() => {
    if (!listening) return;
    const pick = (picked: string) => {
      const { taken, onChange } = latest.current;
      if (picked === taken) {
        setRefused(`${formatKeyCode(picked)} is in use already. Press another one.`);
        return;
      }
      onChange(picked);
      setListening(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      // Escape cancels without changing anything.
      if (event.code === "Escape") setListening(false);
      else pick(event.code);
    };
    const onMouseDown = (event: MouseEvent) => {
      // The left button still has to work this dialog.
      if (event.button === 0) return;
      event.preventDefault();
      const picked = mouseInput(event.button);
      if (picked) pick(picked);
      else setRefused("The right button has a job in the game and here. Press another one.");
    };
    const cancel = (event: MouseEvent) => event.preventDefault();
    window.addEventListener("keydown", onKeyDown, { capture: true });
    window.addEventListener("mousedown", onMouseDown, { capture: true });
    window.addEventListener("contextmenu", cancel, { capture: true });
    return () => {
      window.removeEventListener("keydown", onKeyDown, { capture: true });
      window.removeEventListener("mousedown", onMouseDown, { capture: true });
      window.removeEventListener("contextmenu", cancel, { capture: true });
    };
  }, [listening]);

  return (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <div className="flex items-center gap-3">
        {input ? <Kbd>{formatKeyCode(input)}</Kbd> : <span className="text-sm">None</span>}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            setRefused(null);
            setListening((value) => !value);
          }}
        >
          {listening ? "Press a key or mouse button" : "Change"}
        </Button>
        {input && onClear && !listening ? (
          <Button type="button" variant="ghost" size="sm" onClick={onClear}>
            Remove
          </Button>
        ) : null}
      </div>
      {listening && refused ? (
        <p role="alert" className="text-sm text-destructive">
          {refused}
        </p>
      ) : null}
      <FieldDescription>{description}</FieldDescription>
    </Field>
  );
}
