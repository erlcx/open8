import {
  RankInsignia,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "@open8/ui";

interface RankOption {
  id: string;
  name: string;
  iconUrl: string | null;
}

const NO_RANK = "__none__";

function RankName({
  rank,
  empty = "No rank",
  insignia
}: {
  rank: RankOption | null;
  empty?: string;
  /** Whether to keep space for one, so names line up with those that have it. */
  insignia: boolean;
}) {
  if (!rank) return <span className="text-muted-foreground">{empty}</span>;
  return (
    <span className="flex min-w-0 items-center gap-2">
      {insignia ? <RankInsignia src={rank.iconUrl} /> : null}
      <span className="truncate">{rank.name}</span>
    </span>
  );
}

/** Someone's rank, read as text and changed by clicking it. */
export function RankSelect({
  ranks,
  current,
  onChange,
  empty,
  label,
  disabled,
  readOnly
}: {
  /** The ranks to choose from. The one they have is there either way. */
  ranks: RankOption[];
  current: RankOption | null;
  onChange: (rank: RankOption | null) => void;
  /** What having none is called. */
  empty?: string;
  label: string;
  disabled?: boolean;
  readOnly: boolean;
}) {
  const options = !current || ranks.some((rank) => rank.id === current.id) ? ranks : [current, ...ranks];
  const insignia = options.some((rank) => rank.iconUrl);
  if (readOnly || options.length === 0) {
    return <RankName rank={current} empty={empty} insignia={insignia} />;
  }
  return (
    <Select
      value={current?.id ?? NO_RANK}
      onValueChange={(value) => onChange(options.find((rank) => rank.id === value) ?? null)}
      disabled={disabled}
    >
      <SelectTrigger
        aria-label={label}
        className="-ml-2 h-8 w-auto max-w-full border-transparent bg-transparent px-2 hover:bg-accent"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="max-w-none">
        {options.map((rank) => (
          <SelectItem key={rank.id} value={rank.id}>
            <RankName rank={rank} insignia={insignia} />
          </SelectItem>
        ))}
        <SelectItem value={NO_RANK}>
          <RankName rank={null} empty={empty} insignia={insignia} />
        </SelectItem>
      </SelectContent>
    </Select>
  );
}
