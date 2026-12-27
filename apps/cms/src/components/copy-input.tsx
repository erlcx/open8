import { Copy } from "lucide-react";
import { FieldControl, IconButton, Input, useToast } from "@openten8/ui";

/** A read-only value with a copy button, for use inside a `Field`. */
export function CopyInput({ value, name }: { value: string; name: string }) {
  const { toast } = useToast();

  function copy() {
    navigator.clipboard.writeText(value).then(
      () => toast({ title: `${name} copied`, variant: "success" }),
      () => toast({ title: "Couldn't copy it", variant: "destructive" })
    );
  }

  return (
    <div className="flex gap-2">
      <FieldControl>
        <Input
          readOnly
          value={value}
          className="font-mono text-xs"
          onFocus={(event) => event.target.select()}
        />
      </FieldControl>
      <IconButton label={`Copy ${name}`} variant="outline" onClick={copy}>
        <Copy />
      </IconButton>
    </div>
  );
}
