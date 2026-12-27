import { Button, Card } from "@open8/ui";

import { useConfirm } from "../lib/use-confirm";

/** The last thing on a settings tab: delete what the page is about. */
export function DeleteSection({
  name,
  noun,
  consequence,
  onDelete
}: {
  /** The thing's own name, for the question. */
  name: string;
  /** What it is, e.g. "document". */
  noun: string;
  /** What goes with it. */
  consequence: string;
  /** Errors propagate: the dialog stays open and reports them. */
  onDelete: () => Promise<void>;
}) {
  const { confirm, dialog } = useConfirm();
  const label = `Delete ${noun}`;

  return (
    <Card className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h2 className="text-[17px] font-semibold leading-6">{label}</h2>
        <p className="text-sm text-muted-foreground">{consequence}</p>
      </div>
      <Button
        type="button"
        variant="destructive"
        className="shrink-0 self-start sm:self-auto"
        onClick={() =>
          confirm({
            title: `Delete ${name}?`,
            description: consequence,
            confirmLabel: label,
            destructive: true,
            onConfirm: onDelete
          })
        }
      >
        {label}
      </Button>
      {dialog}
    </Card>
  );
}
