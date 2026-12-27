import * as React from "react";
import { Upload } from "lucide-react";

import { cn } from "../lib/utils";

export interface DropzoneProps extends Omit<React.ComponentPropsWithoutRef<"button">, "onDrop" | "title"> {
  /** Called with the selected/dropped files (presentational only — no upload). */
  onFiles?: (files: File[]) => void;
  accept?: string;
  multiple?: boolean;
  disabled?: boolean;
  title?: React.ReactNode;
  hint?: React.ReactNode;
  icon?: React.ReactNode;
}

/** Drag-and-drop / click file picker. Handles selection UI, not uploading. */
export const Dropzone = React.forwardRef<HTMLButtonElement, DropzoneProps>(
  ({ className, onFiles, accept, multiple = false, disabled = false, title, hint, icon, ...props }, ref) => {
    const inputRef = React.useRef<HTMLInputElement>(null);
    const [dragOver, setDragOver] = React.useState(false);

    const emit = (list: FileList | null) => {
      if (!list || list.length === 0) return;
      onFiles?.(Array.from(list));
    };

    return (
      <>
        <button
          ref={ref}
          type="button"
          aria-label={typeof title === "string" ? title : "Choose files to upload"}
          aria-disabled={disabled || undefined}
          onClick={() => !disabled && inputRef.current?.click()}
          onDragOver={(e) => {
            if (disabled) return;
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            if (disabled) return;
            e.preventDefault();
            setDragOver(false);
            emit(e.dataTransfer.files);
          }}
          className={cn(
            "flex cursor-pointer flex-col items-center justify-center gap-2 border border-dashed px-6 py-8 text-center outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
            dragOver ? "border-primary bg-primary/5" : "border-border hover:border-primary/50 hover:bg-muted/40",
            disabled && "pointer-events-none opacity-50",
            className,
          )}
          {...props}
        >
          <span className="text-muted-foreground [&_svg]:size-6">{icon ?? <Upload aria-hidden />}</span>
          <p className="text-sm font-medium">{title ?? "Drop files here or click to browse"}</p>
          {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
        </button>
        <input
          ref={inputRef}
          type="file"
          aria-label={typeof title === "string" ? title : "Choose files to upload"}
          accept={accept}
          multiple={multiple}
          disabled={disabled}
          className="hidden"
          onChange={(e) => emit(e.target.files)}
        />
      </>
    );
  },
);
Dropzone.displayName = "Dropzone";
