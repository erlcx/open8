import { useId } from "react";
import {
  cn,
  Field,
  FieldControl,
  FieldDescription,
  FieldLabel,
  Input,
  Switch,
  visibleFill
} from "@open8/ui";

/** A pragmatic list of common timezones for the picker. */
export const timezoneOptions = [
  "UTC",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Sao_Paulo",
  "Europe/London",
  "Europe/Berlin",
  "Europe/Lisbon",
  "Europe/Moscow",
  "Asia/Dubai",
  "Asia/Kolkata",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Perth",
  "Australia/Darwin",
  "Australia/Adelaide",
  "Australia/Brisbane",
  "Australia/Melbourne",
  "Australia/Hobart",
  "Australia/Sydney",
  "Pacific/Auckland"
];

/** "Europe/London" as "London". */
export const timezoneLabel = (zone: string) =>
  (zone.split("/").pop() ?? zone).replaceAll("_", " ");

/** What can be typed about the community. Empty text means there is none. */
export interface CommunityFieldValues {
  name: string;
  shortName: string;
  description: string;
  logoUrl: string;
  bannerUrl: string;
  accentColor: string;
  timezone: string;
  erlcServerCode: string;
  discordInviteUrl: string;
  website: string;
  youtube: string;
  /** X (formerly Twitter) profile URL. */
  twitter: string;
  warningPointLimit: string;
  /** "0" is Sunday. */
  weekStartsOn: string;
}

export type CommunityFieldErrors = Partial<Record<keyof CommunityFieldValues, string>>;

function isHttpUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

/** An upload of ours, kept without the site's address, or an image elsewhere. */
function isImageUrl(value: string) {
  return value.startsWith("/images/") || isHttpUrl(value);
}

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/** The API's rules, checked before sending. Expects trimmed values. */
export function validateCommunityFields(values: CommunityFieldValues): CommunityFieldErrors {
  const errors: CommunityFieldErrors = {};

  if (values.name.length < 2) errors.name = "Use at least 2 characters.";
  if (values.erlcServerCode.length > 80) errors.erlcServerCode = "Use at most 80 characters.";
  for (const key of ["logoUrl", "bannerUrl"] as const) {
    if (values[key] && !isImageUrl(values[key])) errors[key] = "Choose the image again.";
  }
  for (const key of ["discordInviteUrl", "website", "youtube", "twitter"] as const) {
    if (values[key] && !isHttpUrl(values[key])) {
      errors[key] = "Use a full address, starting with https://.";
    }
  }
  if (values.accentColor && !HEX_COLOR.test(values.accentColor)) {
    errors.accentColor = "Use a color code like #2563eb.";
  }

  const limit = values.warningPointLimit;
  if (limit && !(/^\d+$/.test(limit) && Number(limit) >= 1 && Number(limit) <= 1000)) {
    errors.warningPointLimit = "Use a whole number from 1 to 1000.";
  }

  return errors;
}

export function hasErrors(errors: CommunityFieldErrors) {
  return Object.keys(errors).length > 0;
}

/** The accent color: type it, or pick it from the swatch, which shows the shade the apps will use. */
export function AccentColorField({
  value,
  onChange,
  error
}: {
  value: string;
  onChange: (value: string) => void;
  error?: string;
}) {
  const color = HEX_COLOR.test(value.trim()) ? value.trim() : null;
  return (
    <Field error={error}>
      <FieldLabel>Accent color</FieldLabel>
      <div className="flex items-center gap-3">
        <label
          className={cn(
            "relative size-9 shrink-0 cursor-pointer rounded-md focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-background",
            !color && "bg-primary"
          )}
          style={color ? { backgroundColor: visibleFill(color) } : undefined}
        >
          <input
            type="color"
            aria-label="Pick an accent color"
            value={color ?? "#1d4ed8"}
            onChange={(event) => onChange(event.target.value)}
            className="absolute inset-0 size-full cursor-pointer opacity-0"
          />
        </label>
        <FieldControl>
          <Input
            value={value}
            onChange={(event) => onChange(event.target.value)}
            placeholder="#1d4ed8"
            className="max-w-32"
          />
        </FieldControl>
      </div>
      <FieldDescription>
        Used for main buttons. Very dark colors are lightened so buttons can be seen.
      </FieldDescription>
    </Field>
  );
}

/** Turns the CAD or Radio on or off. */
export function AppSwitch({
  label,
  description,
  checked,
  disabled,
  onChange
}: {
  label: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-4">
      <label htmlFor={id} className="min-w-0 cursor-pointer">
        <span className="text-sm font-medium">{label}</span>
        <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>
      </label>
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} aria-label={label} />
    </div>
  );
}
