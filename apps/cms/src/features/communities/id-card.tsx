import type { HomeSummary } from "@open8/types";
import { Card, DepartmentCrest, PersonAvatar, RankInsignia } from "@open8/ui";

export type CardHolder = Pick<HomeSummary["me"], "name" | "imageUrl" | "staffRank" | "departments">;

/** Who someone is in the community: their staff rank, and each department they serve in. */
export function IdCard({ name, imageUrl, staffRank, departments }: CardHolder) {
  return (
    <Card>
      <div className="flex items-center gap-4 p-5">
        <PersonAvatar size="xl" name={name} src={imageUrl} />
        <div className="min-w-0">
          <p className="break-words font-display text-xl font-bold leading-6">{name}</p>
          <p className="mt-0.5 text-sm text-muted-foreground">{staffRank?.name ?? "Member"}</p>
        </div>
      </div>
      {departments.length > 0 ? (
        <ul className="divide-y divide-border border-t border-border">
          {departments.map((department) => (
            <li key={department.id} className="flex items-center gap-4 px-5 py-4">
              <DepartmentCrest department={department} size="lg" />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 font-display text-[17px] font-semibold leading-6">
                  <span className="min-w-0 break-words">{department.rank?.name ?? "No rank yet"}</span>
                  {department.rank?.iconUrl ? (
                    <RankInsignia src={department.rank.iconUrl} className="size-5" />
                  ) : null}
                </p>
                <p className="break-words text-sm text-muted-foreground">{department.name}</p>
                {department.callsign ? <p className="text-callsign mt-1">{department.callsign}</p> : null}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </Card>
  );
}
