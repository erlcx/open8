import type { ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  ErrorState,
  Forbidden,
  Input,
  LoadingState,
  PageHeader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "@open8/ui";
import { errorMessage, isForbidden } from "@open8/api-client";

/** Search boxes and filters keep what they're set to in the address, without a Back step each. */
export const inAddress = { replace: true };

export function SearchInput({
  value,
  onChange,
  label,
  placeholder
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  placeholder: string;
}) {
  return (
    <Input
      type="search"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      aria-label={label}
      placeholder={placeholder}
      className="w-full sm:w-56"
    />
  );
}

export function FilterSelect({
  value,
  onChange,
  label,
  options
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  options: { value: string; label: string }[];
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="w-auto min-w-32 gap-3" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="max-w-none">
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** One kind of record: its title and tools, then a row for each. */
export function RecordList<T extends { id: string }>({
  title,
  query,
  items,
  limit,
  actions,
  empty,
  children
}: {
  title: string;
  query: { isPending: boolean; error: unknown; refetch: () => unknown };
  items: T[] | undefined;
  /** The most the server sends at once. */
  limit: number;
  actions: ReactNode;
  /** What to say where the first row would be. */
  empty: string;
  children: (item: T) => ReactNode;
}) {
  const full = items !== undefined && items.length >= limit;
  return (
    <>
      <PageHeader title={title} count={full ? undefined : items?.length} actions={actions} />
      <div className="mt-4">
        {items === undefined ? (
          query.isPending ? (
            <LoadingState />
          ) : isForbidden(query.error) ? (
            <Forbidden description="Your ranks don't let you read these records. Ask staff if you need to." />
          ) : (
            <ErrorState description={errorMessage(query.error)} onRetry={() => void query.refetch()} />
          )
        ) : items.length === 0 ? (
          <p className="py-3 text-sm text-muted-foreground">{empty}</p>
        ) : (
          <>
            <Rows>
              {items.map((item) => (
                <li key={item.id}>{children(item)}</li>
              ))}
            </Rows>
            {full ? (
              <p className="py-4 text-sm text-muted-foreground">
                These are the first {limit}. Search to find the rest.
              </p>
            ) : null}
          </>
        )}
      </div>
    </>
  );
}

/** Rows whose text lines up with the title above them. */
export function Rows({ children }: { children: ReactNode }) {
  return <ul className="-mx-2.5">{children}</ul>;
}

/** One record. The whole row opens it. */
export function RecordRow({
  to,
  lead,
  title,
  detail,
  children
}: {
  /** Null when this member may not open it. */
  to: string | null;
  lead?: ReactNode;
  title: ReactNode;
  detail?: ReactNode;
  /** What stands at the end of the row: a status, an amount, a date. */
  children?: ReactNode;
}) {
  const { pathname, search } = useLocation();
  const row = "flex min-h-14 items-center gap-3 rounded px-2.5 py-2 sm:gap-4";
  const content = (
    <>
      {lead}
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 break-words text-[15px] font-semibold leading-5">{title}</span>
        {detail ? (
          <span className="line-clamp-2 break-words text-[13px] leading-[18px] text-muted-foreground">
            {detail}
          </span>
        ) : null}
      </span>
      {children}
    </>
  );
  if (!to) return <div className={row}>{content}</div>;
  return (
    <Link
      to={to}
      state={{ list: pathname + search }}
      className={`${row} outline-none hover:bg-accent/60 focus-visible:bg-accent/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring`}
    >
      {content}
    </Link>
  );
}

/** The date at the end of a row. */
export function RowDate({ children }: { children: ReactNode }) {
  return (
    <span className="shrink-0 text-right text-[13px] tabular-nums text-muted-foreground sm:w-20 sm:text-sm">
      {children}
    </span>
  );
}
