import { useId } from "react";
import type { CommunityAccessMode } from "@open8/types";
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

export const accessModeDescription: Record<CommunityAccessMode, string> = {
  private: "Invite only. Staff add members directly.",
  application: "People apply to join and staff review them.",
  public: "Anyone can join instantly."
};

export const accessModeOptions: CommunityAccessMode[] = ["private", "application", "public"];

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

/** Editable community fields shared by the setup and settings forms. */
export interface CommunityFieldValues {
  name: string;
  shortName: string;
  description: string;
  logoUrl: string;
  bannerUrl: string;
  accentColor: string;
  region: string;
  timezone: string;
  discordInviteUrl: string;
  erlcServerCode: string;
  accessMode: CommunityAccessMode;
  cadEnabled: boolean;
  radioEnabled: boolean;
  website: string;
  /** X (formerly Twitter) profile URL. */
  twitter: string;
  youtube: string;
}

export type CommunityFieldErrors = Partial<Record<keyof CommunityFieldValues, string>>;

export const emptyCommunityValues: CommunityFieldValues = {
  name: "",
  shortName: "",
  description: "",
  logoUrl: "",
  bannerUrl: "",
  accentColor: "",
  region: "",
  timezone: "UTC",
  discordInviteUrl: "",
  erlcServerCode: "",
  accessMode: "private",
  cadEnabled: true,
  radioEnabled: true,
  website: "",
  twitter: "",
  youtube: ""
};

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

/**
 * Client-side validation that mirrors the platform API's rules so users get
 * immediate feedback. The server remains the source of truth.
 */
export function validateCommunityFields(
  edited: Partial<CommunityFieldValues>
): CommunityFieldErrors {
  const values = { ...emptyCommunityValues, ...edited };
  const errors: CommunityFieldErrors = {};
  const name = values.name.trim();

  if (name.length < 2) {
    errors.name = "Name must be at least 2 characters.";
  } else if (name.length > 120) {
    errors.name = "Name must be at most 120 characters.";
  }

  if (values.shortName.trim().length > 24) {
    errors.shortName = "Short name must be at most 24 characters.";
  }
  if (values.description.trim().length > 1000) {
    errors.description = "Description must be at most 1000 characters.";
  }
  if (values.logoUrl.trim() && !isImageUrl(values.logoUrl.trim())) {
    errors.logoUrl = "Enter a valid http(s) URL.";
  }
  if (values.bannerUrl.trim() && !isImageUrl(values.bannerUrl.trim())) {
    errors.bannerUrl = "Enter a valid http(s) URL.";
  }
  if (values.discordInviteUrl.trim() && !isHttpUrl(values.discordInviteUrl.trim())) {
    errors.discordInviteUrl = "Enter a valid http(s) URL.";
  }
  if (values.website.trim() && !isHttpUrl(values.website.trim())) {
    errors.website = "Enter a valid http(s) URL.";
  }
  if (values.twitter.trim() && !isHttpUrl(values.twitter.trim())) {
    errors.twitter = "Enter a valid http(s) URL.";
  }
  if (values.youtube.trim() && !isHttpUrl(values.youtube.trim())) {
    errors.youtube = "Enter a valid http(s) URL.";
  }
  if (values.region.trim().length > 80) {
    errors.region = "Region must be at most 80 characters.";
  }
  if (values.erlcServerCode.trim().length > 80) {
    errors.erlcServerCode = "Server code must be at most 80 characters.";
  }
  if (values.accentColor.trim() && !HEX_COLOR.test(values.accentColor.trim())) {
    errors.accentColor = "Use a hex color like #2563eb.";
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
