import { departmentColors } from "@open8/types";
import {
  CommunityImagePicker,
  cn,
  DepartmentPlate,
  Field,
  FieldControl,
  FieldDescription,
  FieldLabel,
  Input,
  Textarea
} from "@open8/ui";

import { api, type CreateDepartmentInput, type Department } from "../../lib/api";

export interface DepartmentValues {
  name: string;
  shortName: string;
  color: string;
  callsignFormat: string;
  iconUrl: string | null;
  description: string;
}

export type DepartmentErrors = Partial<Record<keyof DepartmentValues, string>>;

export function departmentValues(department: Department): DepartmentValues {
  return {
    name: department.name,
    shortName: department.shortName ?? "",
    color: department.color,
    callsignFormat: department.callsignFormat ?? "",
    iconUrl: department.iconUrl,
    description: department.description ?? ""
  };
}

/** The values as they'd be saved. */
export function cleanDepartment(values: DepartmentValues): DepartmentValues {
  return {
    ...values,
    name: values.name.trim(),
    shortName: values.shortName.trim(),
    callsignFormat: values.callsignFormat.trim().toUpperCase(),
    description: values.description.trim()
  };
}

export function checkDepartment(values: DepartmentValues): DepartmentErrors {
  const errors: DepartmentErrors = {};
  if (values.name.length < 2) errors.name = "Enter a name of at least 2 characters.";
  if (!values.shortName) errors.shortName = "Enter a short name.";
  return errors;
}

export function departmentInput(values: DepartmentValues): CreateDepartmentInput {
  return {
    ...values,
    callsignFormat: values.callsignFormat || null,
    description: values.description || null
  };
}

/** Everything about a department that can be edited, for the dialog and the settings tab. */
export function DepartmentFields({
  values,
  errors,
  onChange
}: {
  values: DepartmentValues;
  errors: DepartmentErrors;
  onChange: (change: Partial<DepartmentValues>) => void;
}) {
  return (
    <>
      <Field required error={errors.name}>
        <FieldLabel>Name</FieldLabel>
        <FieldControl>
          <Input
            value={values.name}
            onChange={(event) => onChange({ name: event.target.value })}
            placeholder="Liberty State Police"
            maxLength={120}
            required
          />
        </FieldControl>
      </Field>

      <div className="grid gap-4 sm:grid-cols-[8rem_minmax(0,1fr)] sm:gap-6">
        <Field required error={errors.shortName}>
          <FieldLabel>Short name</FieldLabel>
          <FieldControl>
            <Input
              value={values.shortName}
              onChange={(event) => onChange({ shortName: event.target.value })}
              placeholder="LSP"
              maxLength={24}
              required
            />
          </FieldControl>
          <FieldDescription>Also its web address.</FieldDescription>
        </Field>
        <ColorField
          color={values.color}
          onChange={(color) => onChange({ color })}
          preview={
            <DepartmentPlate
              department={{ name: values.name, shortName: values.shortName.trim() || "LSP", color: values.color }}
            />
          }
        />
      </div>

      <Field>
        <FieldLabel>Badge</FieldLabel>
        <CommunityImagePicker
          api={api}
          scope="department_icon"
          value={values.iconUrl}
          onChange={(iconUrl) => onChange({ iconUrl })}
        />
        <FieldDescription>Without one, the short name is shown on the color.</FieldDescription>
      </Field>

      <Field>
        <FieldLabel>Callsign format</FieldLabel>
        <FieldControl>
          <Input
            value={values.callsignFormat}
            onChange={(event) => onChange({ callsignFormat: event.target.value })}
            placeholder="1L-NN"
            maxLength={32}
            className="max-w-40"
          />
        </FieldControl>
        <FieldDescription>
          Each N is a digit: 1L-NN allows 1L-00 to 1L-99. Without a format, members can't have callsigns.
        </FieldDescription>
      </Field>

      <Field>
        <FieldLabel>Description</FieldLabel>
        <FieldControl>
          <Textarea
            value={values.description}
            onChange={(event) => onChange({ description: event.target.value })}
            rows={3}
            maxLength={1000}
            placeholder="Statewide patrol and traffic enforcement."
          />
        </FieldControl>
      </Field>
    </>
  );
}

/** For screen readers, in the order of `departmentColors`. */
const colorNames = ["Blue", "Brown", "Red", "Purple", "Green", "Orange", "Pink", "Gray"];

function ColorField({
  color,
  onChange,
  preview
}: {
  color: string;
  onChange: (color: string) => void;
  preview: React.ReactNode;
}) {
  const custom = !departmentColors.some((option) => option === color);
  const swatch =
    "size-7 cursor-pointer rounded ring-foreground ring-offset-2 ring-offset-popover outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring";

  return (
    <fieldset className="flex min-w-0 flex-col gap-1.5">
      <legend className="mb-1.5 flex items-center gap-3 text-sm font-medium">
        Color
        {preview}
      </legend>
      <div className="flex min-h-9 flex-wrap items-center gap-2">
        {departmentColors.map((option, index) => (
          <button
            key={option}
            type="button"
            aria-label={colorNames[index]}
            aria-pressed={option === color}
            className={cn(swatch, option === color && "ring-2")}
            style={{ backgroundColor: option }}
            onClick={() => onChange(option)}
          />
        ))}
        <label className="relative flex h-7 cursor-pointer items-center gap-2 rounded text-[13px] text-muted-foreground hover:text-foreground">
          <input
            type="color"
            value={color}
            onChange={(event) => onChange(event.target.value)}
            className={cn(
              swatch,
              "appearance-none border-0 bg-transparent p-0 [&::-moz-color-swatch]:rounded [&::-moz-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded [&::-webkit-color-swatch]:border-0",
              custom ? "ring-2" : "sr-only"
            )}
          />
          Custom
        </label>
      </div>
    </fieldset>
  );
}
