import * as React from "react";
import { Slot } from "@radix-ui/react-slot";

import { cn } from "../lib/utils";
import { Label } from "./label";

interface FieldContextValue {
  id: string;
  descriptionId: string;
  errorId: string;
  invalid: boolean;
  required: boolean;
}

const FieldContext = React.createContext<FieldContextValue | null>(null);

function useFieldContext(component: string) {
  const ctx = React.useContext(FieldContext);
  if (!ctx) throw new Error(`${component} must be used within <Field>`);
  return ctx;
}

export interface FieldProps extends React.ComponentPropsWithoutRef<"div"> {
  /** Provide your own id, otherwise one is generated and shared with the label/control. */
  id?: string;
  error?: string;
  required?: boolean;
}

/**
 * Groups a label, control, description, and error message and wires the
 * accessibility attributes (`htmlFor`, `aria-describedby`, `aria-invalid`)
 * between them automatically.
 */
export const Field = React.forwardRef<HTMLDivElement, FieldProps>(
  ({ className, id, error, required = false, children, ...props }, ref) => {
    const generatedId = React.useId();
    const fieldId = id ?? generatedId;
    const value = React.useMemo<FieldContextValue>(
      () => ({
        id: fieldId,
        descriptionId: `${fieldId}-description`,
        errorId: `${fieldId}-error`,
        invalid: Boolean(error),
        required,
      }),
      [fieldId, error, required],
    );

    return (
      <FieldContext.Provider value={value}>
        <div ref={ref} className={cn("flex flex-col gap-1.5", className)} {...props}>
          {children}
          {error ? (
            <p id={value.errorId} className="text-xs font-medium text-destructive">
              {error}
            </p>
          ) : null}
        </div>
      </FieldContext.Provider>
    );
  },
);
Field.displayName = "Field";

export const FieldLabel = React.forwardRef<
  React.ElementRef<typeof Label>,
  Omit<React.ComponentPropsWithoutRef<typeof Label>, "htmlFor" | "required">
>((props, ref) => {
  const { id, required } = useFieldContext("FieldLabel");
  return <Label ref={ref} htmlFor={id} required={required} {...props} />;
});
FieldLabel.displayName = "FieldLabel";

function controlProps({ id, invalid, descriptionId, errorId }: FieldContextValue) {
  return {
    id,
    "aria-invalid": invalid || undefined,
    "aria-describedby": invalid ? errorId : descriptionId,
  };
}

/** Wraps a single form control and injects id + aria wiring from the field. */
export function FieldControl({ children }: { children: React.ReactElement }) {
  return <Slot {...controlProps(useFieldContext("FieldControl"))}>{children}</Slot>;
}

/**
 * The same wiring for a control whose focusable part is inside it, where a `FieldControl`
 * around it can't reach. Nothing outside a field.
 */
export function useFieldControlProps() {
  const ctx = React.useContext(FieldContext);
  return ctx ? controlProps(ctx) : undefined;
}

export const FieldDescription = React.forwardRef<HTMLParagraphElement, React.ComponentPropsWithoutRef<"p">>(
  ({ className, ...props }, ref) => {
    const { descriptionId } = useFieldContext("FieldDescription");
    return <p ref={ref} id={descriptionId} className={cn("text-xs text-muted-foreground", className)} {...props} />;
  },
);
FieldDescription.displayName = "FieldDescription";
