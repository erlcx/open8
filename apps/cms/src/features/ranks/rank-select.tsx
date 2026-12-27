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
  ranks: RankOption[];
  current: RankOption | null;
  onChange: (rankId: string | null) => void;
  /** What having none is called. */
  empty?: string;
  label: string;
  disabled?: boolean;
  readOnly: boolean;
}) {
  const insignia = [...ranks, current].some((rank) => rank?.iconUrl);
  if (readOnly || (ranks.length === 0 && !current)) {
    return <RankName rank={current} empty={empty} insignia={insignia} />;
  }
  return (
    <Select
      value={current?.id ?? NO_RANK}
      onValueChange={(value) => onChange(value === NO_RANK ? null : value)}
      disabled={disabled}
    >
      <SelectTrigger
        aria-label={label}
        className="-ml-2 h-8 w-auto max-w-full border-transparent bg-transparent px-2 hover:bg-accent"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="max-w-none">
        <SelectItem value={NO_RANK}>
          <RankName rank={null} empty={empty} insignia={insignia} />
        </SelectItem>
        {ranks.map((rank) => (
          <SelectItem key={rank.id} value={rank.id}>
            <RankName rank={rank} insignia={insignia} />
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
