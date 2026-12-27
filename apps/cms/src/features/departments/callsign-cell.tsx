import { useEffect, useRef, useState } from "react";
import { Input, useToast } from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import { useSetDepartmentMemberCallsign } from "../../lib/departments";

/** True when a callsign fits the template (each `N` a digit, other chars literal). */
function callsignMatchesFormat(callsign: string, format: string) {
  if (callsign.length !== format.length) return false;
  for (let i = 0; i < format.length; i++) {
    const f = format[i];
    const c = callsign[i];
    if (f === "N") {
      if (c < "0" || c > "9") return false;
    } else if (c !== f) {
      return false;
    }
  }
  return true;
}

/** A callsign, read as text. Clicking it opens an input that saves when you leave it. */
export function CallsignCell({
  department: { id: departmentId, callsignFormat: format },
  membershipId,
  memberName,
  current,
  canManage
}: {
  department: { id: string; callsignFormat: string | null };
  membershipId: string;
  memberName: string;
  current: string | null;
  canManage: boolean;
}) {
  const { toast } = useToast();
  const mutation = useSetDepartmentMemberCallsign(departmentId);
  /** What's being typed, or null while it's only being read. */
  const [draft, setDraft] = useState<string | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  /** Set when the keyboard ended the edit, so focus goes back to where it was. */
  const refocus = useRef(false);

  useEffect(() => {
    if (draft === null && refocus.current) {
      refocus.current = false;
      button.current?.focus();
    }
  }, [draft]);

  if (!canManage || !format) {
    return <span className="text-callsign">{current}</span>;
  }

  if (draft === null) {
    return (
      <button
        ref={button}
        type="button"
        aria-label={`Callsign of ${memberName}: ${current ?? "none"}`}
        disabled={mutation.isPending}
        onClick={() => setDraft(current ?? "")}
        className="-ml-2 h-8 whitespace-nowrap rounded px-2 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
      >
        {mutation.isPending ? (
          <span className="text-callsign">{mutation.variables.callsign}</span>
        ) : current ? (
          <span className="text-callsign">{current}</span>
        ) : (
          <span className="text-muted-foreground">Add callsign</span>
        )}
      </button>
    );
  }

  const typed = draft.trim().toUpperCase();
  const valid = typed === "" || callsignMatchesFormat(typed, format);

  function save() {
    setDraft(null);
    if (typed === (current ?? "")) return;
    if (!valid) {
      toast({
        title: `${typed} doesn't fit ${format}`,
        description: "Each N is a digit.",
        variant: "destructive"
      });
      return;
    }
    mutation.mutate(
      { membershipId, callsign: typed || null },
      {
        onSuccess: () => toast({ title: "Callsign saved", variant: "success" }),
        onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
      }
    );
  }

  return (
    <Input
      autoFocus
      onFocus={(event) => event.target.select()}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={save}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          // Or the same key press would land on the button that takes the input's place.
          event.preventDefault();
          refocus.current = true;
          save();
        } else if (event.key === "Escape") {
          refocus.current = true;
          setDraft(null);
        }
      }}
      placeholder={format}
      maxLength={format.length}
      aria-label={`Callsign of ${memberName}`}
      aria-invalid={(draft.length === format.length && !valid) || undefined}
      className="text-callsign -ml-2 h-8 w-28 px-2 uppercase"
    />
  );
}
