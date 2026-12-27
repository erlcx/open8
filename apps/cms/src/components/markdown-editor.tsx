import { useId, useRef, useState, type ChangeEvent, type KeyboardEvent, type RefObject } from "react";
import { Bold, Heading, Image, Link, List } from "lucide-react";
import {
  Label,
  SegmentedControl,
  SegmentedControlItem,
  Textarea,
  Toolbar,
  ToolbarButton,
  cn,
  useToast
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import { api } from "../lib/api";
import { Markdown } from "./markdown";

/** What's selected in the textarea, and the text around it. */
interface Selection {
  start: number;
  end: number;
  text: string;
  value: string;
}

/** Replaces `from`..`to`, then selects part of the new text (counted from its start). */
interface Edit {
  from: number;
  to: number;
  text: string;
  select: [number, number];
}

const bold = ({ start, end, text, value }: Selection): Edit => {
  if (value.slice(start - 2, start) === "**" && value.slice(end, end + 2) === "**") {
    return { from: start - 2, to: end + 2, text, select: [0, text.length] };
  }
  const words = text || "bold text";
  return { from: start, to: end, text: `**${words}**`, select: [2, 2 + words.length] };
};

const link = ({ start, end, text }: Selection): Edit => {
  const words = text || "link text";
  const url = words.length + 3;
  return { from: start, to: end, text: `[${words}](https://)`, select: [url, url + 8] };
};

/** Puts `mark` before every selected line, or takes it away when they all have it. */
const lines =
  (mark: string) =>
  ({ start, end, value }: Selection): Edit => {
    const from = value.lastIndexOf("\n", start - 1) + 1;
    const next = value.indexOf("\n", end);
    const to = next === -1 ? value.length : next;
    const block = value.slice(from, to).split("\n");
    const marked = block.every((line) => line.startsWith(mark));
    const text = block.map((line) => (marked ? line.slice(mark.length) : mark + line)).join("\n");
    return { from, to, text, select: block.length > 1 ? [0, text.length] : [text.length, text.length] };
  };

/** A picture is a paragraph of its own, or it sticks to the text above it. */
const picture =
  (url: string) =>
  ({ end }: Selection): Edit => {
    const text = `\n\n![](${url})\n\n`;
    return { from: end, to: end, text, select: [text.length, text.length] };
  };

function apply(textarea: HTMLTextAreaElement | null, edit: (selection: Selection) => Edit) {
  if (!textarea) return;
  const { selectionStart: start, selectionEnd: end, value } = textarea;
  const { from, to, text, select } = edit({ start, end, text: value.slice(start, end), value });
  textarea.focus();
  textarea.setSelectionRange(from, to);
  // Typing it in keeps undo working. A hidden textarea can't be typed in.
  if (!document.execCommand("insertText", false, text)) {
    textarea.setRangeText(text, from, to, "end");
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  }
  textarea.setSelectionRange(from + select[0], from + select[1]);
}

/** A text box for markdown, with buttons for people who don't know it, and a preview. */
export function MarkdownEditor({
  value,
  onChange,
  placeholder
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  const id = useId();
  const textarea = useRef<HTMLTextAreaElement>(null);
  const [mode, setMode] = useState("write");
  const writing = mode === "write";

  function handleKeyDown(event: KeyboardEvent) {
    if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) return;
    const edit = { b: bold, k: link }[event.key.toLowerCase()];
    if (!edit) return;
    event.preventDefault();
    apply(textarea.current, edit);
  }

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>Text</Label>
      <div className="overflow-hidden rounded border border-input bg-background focus-within:border-ring">
        <div className="flex flex-wrap items-center justify-between gap-1 bg-card p-1">
          <Toolbar aria-label="Formatting" className={cn("p-0", !writing && "invisible")}>
            <Tool label="Heading" onClick={() => apply(textarea.current, lines("## "))}>
              <Heading aria-hidden />
            </Tool>
            <Tool label="Bold" onClick={() => apply(textarea.current, bold)}>
              <Bold aria-hidden />
            </Tool>
            <Tool label="List" onClick={() => apply(textarea.current, lines("- "))}>
              <List aria-hidden />
            </Tool>
            <Tool label="Link" onClick={() => apply(textarea.current, link)}>
              <Link aria-hidden />
            </Tool>
            <PictureTool textarea={textarea} />
          </Toolbar>
          <SegmentedControl
            aria-label="Write or preview"
            className="p-0"
            value={mode}
            onValueChange={(next) => next && setMode(next)}
          >
            <SegmentedControlItem value="write">Write</SegmentedControlItem>
            <SegmentedControlItem value="preview">Preview</SegmentedControlItem>
          </SegmentedControl>
        </div>
        <Textarea
          id={id}
          ref={textarea}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={handleKeyDown}
          maxLength={100000}
          className={cn(
            "min-h-96 resize-y rounded-none border-0 px-4 py-3 text-base leading-[26px] [field-sizing:content] focus-visible:ring-inset",
            !writing && "hidden"
          )}
          placeholder={placeholder}
        />
        {writing ? null : (
          <div className="min-h-96 px-4 py-3">
            {value.trim() ? (
              <Markdown>{value}</Markdown>
            ) : (
              <p className="text-muted-foreground">Nothing written yet.</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function Tool({ label, ...props }: { label: string } & React.ComponentProps<typeof ToolbarButton>) {
  return <ToolbarButton type="button" iconOnly aria-label={label} title={label} {...props} />;
}

function PictureTool({ textarea }: { textarea: RefObject<HTMLTextAreaElement | null> }) {
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const { toast } = useToast();

  async function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setUploading(true);
    try {
      apply(textarea.current, picture(await api.uploadImage(file)));
    } catch (error) {
      toast({ title: "Couldn't add the picture", description: errorMessage(error), variant: "destructive" });
    } finally {
      setUploading(false);
    }
  }

  return (
    <>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="hidden"
        aria-hidden
        tabIndex={-1}
        onChange={handleFile}
      />
      <Tool label="Picture" disabled={uploading} onClick={() => input.current?.click()}>
        <Image aria-hidden />
      </Tool>
    </>
  );
}
