import { forwardRef, useId, useState, type ComponentPropsWithoutRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { cn, Input } from "@open8/ui";

import { suggestCallTypes } from "../../lib/call-types";
import { openCallsQuery } from "../../lib/query";

interface CallTypeInputProps
  extends Omit<ComponentPropsWithoutRef<"input">, "value" | "onChange" | "type"> {
  value: string;
  onValueChange: (value: string) => void;
}

/** A call's type: anything can be typed, and common ones are offered while typing. */
export const CallTypeInput = forwardRef<HTMLInputElement, CallTypeInputProps>(
  ({ value, onValueChange, ...props }, ref) => {
    const listId = useId();
    const calls = useQuery(openCallsQuery());
    const [open, setOpen] = useState(false);
    const [active, setActive] = useState(-1);

    const options = open ? suggestCallTypes(value, calls.data?.map((call) => call.type) ?? []) : [];
    const shown = options.length > 0;
    const pick = (type: string) => {
      onValueChange(type);
      setOpen(false);
      setActive(-1);
    };

    return (
      <div className="relative">
        <Input
          {...props}
          ref={ref}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={shown}
          aria-controls={shown ? listId : undefined}
          aria-activedescendant={shown && active >= 0 ? `${listId}-${active}` : undefined}
          autoComplete="off"
          maxLength={120}
          value={value}
          onChange={(event) => {
            onValueChange(event.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onBlur={() => setOpen(false)}
          onKeyDown={(event) => {
            if (!shown) return;
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              const step = event.key === "ArrowDown" ? 1 : -1;
              // One place before the first is the text as typed.
              setActive((current) => ((current + 1 + step + options.length + 1) % (options.length + 1)) - 1);
            } else if ((event.key === "Enter" || event.key === "Tab") && active >= 0) {
              if (event.key === "Enter") event.preventDefault();
              pick(options[active]);
            } else if (event.key === "Escape" && active >= 0) {
              event.stopPropagation();
              event.preventDefault();
              setActive(-1);
            }
          }}
        />
        {shown ? (
          <ul
            id={listId}
            role="listbox"
            aria-label="Types"
            className="absolute inset-x-0 top-full z-20 mt-1 min-w-52 rounded-lg border border-border bg-popover p-1 text-sm shadow-lg"
          >
            {options.map((type, index) => (
              <li
                key={type}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === active}
                className={cn(
                  "cursor-pointer rounded px-2 py-1.5",
                  index === active ? "bg-accent" : "hover:bg-accent"
                )}
                // Keep the focus in the input, which would close the list first.
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => pick(type)}
              >
                {type}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    );
  }
);
CallTypeInput.displayName = "CallTypeInput";
