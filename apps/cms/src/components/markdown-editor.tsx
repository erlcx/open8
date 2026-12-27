import { useId, type ReactNode, type Ref } from "react";
import { Label, Textarea } from "@open8/ui";

import { Markdown } from "./markdown";

/** Writing on the left, the page it makes on the right. */
export function MarkdownEditor({
  value,
  onChange,
  placeholder,
  inputRef,
  actions
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  inputRef?: Ref<HTMLTextAreaElement>;
  /** Beside the label. */
  actions?: ReactNode;
}) {
  const id = useId();
  return (
    <div className="grid gap-x-6 gap-y-4 lg:grid-cols-2">
      <div className="flex flex-col gap-1.5">
        <div className="flex min-h-8 items-center justify-between gap-3">
          <Label htmlFor={id}>Text</Label>
          {actions}
        </div>
        <Textarea
          id={id}
          ref={inputRef}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          maxLength={100000}
          className="min-h-[32rem] flex-1 font-mono leading-6"
          placeholder={placeholder}
        />
        <p className="text-[13px] text-muted-foreground">
          <code>**bold**</code>, <code># heading</code>, <code>- list</code>, <code>[link](https://…)</code>
        </p>
      </div>
      <div className="flex min-w-0 flex-col gap-1.5">
        <p className="flex min-h-8 items-center text-sm font-medium">Preview</p>
        <div className="min-h-32 flex-1 rounded-lg bg-card p-6">
          {value.trim() ? <Markdown>{value}</Markdown> : null}
        </div>
      </div>
    </div>
  );
}
