import { useState } from "react";
import { UserMinus } from "lucide-react";
import {
  Button,
  cn,
  Combobox,
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  IconButton,
  useToast
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import { MemberLink } from "../../components/member-link";
import type { Rank } from "../../lib/api";
import { useSetRank } from "../../lib/ranks";
import { useConfirm } from "../../lib/use-confirm";
import { MemberAvatar } from "../members/member-avatar";

/** Enough of a member to show them and to give them a rank. */
export interface RankCandidate {
  membership: { id: string; slug: string; displayName: string | null };
  account: { displayName: string; robloxUsername: string | null; imageUrl: string | null };
}

const nameOf = ({ membership, account }: RankCandidate) => membership.displayName ?? account.displayName;

const FACES = 4;

/** Who has a rank: their faces in the ladder, and a drawer to add or remove people. */
export function RankMembers({
  rank,
  holders,
  candidates,
  canManage,
  lossNote
}: {
  rank: Rank;
  holders: RankCandidate[];
  /** Who could be given it. Leave out for someone who can't give it to anybody. */
  candidates?: RankCandidate[];
  canManage: boolean;
  /** What somebody loses with it, for the question before removing them. */
  lossNote: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Drawer open={open} onOpenChange={setOpen}>
      <Button
        variant="ghost"
        size="sm"
        className="-ml-3 max-w-full font-normal"
        aria-label={`${rank.name}: ${holders.length} ${holders.length === 1 ? "member" : "members"}`}
        onClick={() => setOpen(true)}
      >
        {holders.length > 0 ? (
          <span className="flex -space-x-1.5">
            {holders.slice(0, FACES).map((holder) => (
              <MemberAvatar
                key={holder.membership.id}
                account={holder.account}
                name={nameOf(holder)}
                size="sm"
              />
            ))}
          </span>
        ) : null}
        <span className={cn("truncate", holders.length > 0 && "text-foreground")}>
          {holders.length === 0
            ? "Nobody"
            : holders.length === 1
              ? nameOf(holders[0])
              : `${holders.length} members`}
        </span>
      </Button>
      <DrawerContent aria-describedby={undefined}>
        <DrawerHeader>
          <DrawerTitle>{rank.name}</DrawerTitle>
        </DrawerHeader>
        {holders.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nobody has this rank.</p>
        ) : (
          <ul className="divide-y divide-border">
            {holders.map((holder) => (
              <HolderRow
                key={holder.membership.id}
                holder={holder}
                rank={rank}
                canManage={canManage}
                lossNote={lossNote}
              />
            ))}
          </ul>
        )}
        {candidates ? (
          <PromoteControl
            rankId={rank.id}
            candidates={candidates.filter(
              (candidate) => !holders.some((holder) => holder.membership.id === candidate.membership.id)
            )}
          />
        ) : null}
      </DrawerContent>
    </Drawer>
  );
}

function HolderRow({
  holder,
  rank,
  canManage,
  lossNote
}: {
  holder: RankCandidate;
  rank: Rank;
  canManage: boolean;
  lossNote: string;
}) {
  const { toast } = useToast();
  const { confirm, dialog } = useConfirm();
  const mutation = useSetRank();
  const name = nameOf(holder);

  // Errors propagate: the confirm dialog keeps itself open and reports them.
  async function handleRemove() {
    await mutation.mutateAsync({ membershipId: holder.membership.id, from: rank.id, to: null });
    toast({ title: `${name} is no longer ${rank.name}`, variant: "success" });
  }

  return (
    <li className="flex items-center gap-3 py-2 text-sm">
      <MemberAvatar account={holder.account} name={name} />
      <span className="min-w-0 flex-1 leading-[18px]">
        <MemberLink slug={holder.membership.slug} className="block truncate font-semibold">
          {name}
        </MemberLink>
        <span className="block truncate text-[13px] text-muted-foreground">
          {holder.account.robloxUsername}
        </span>
      </span>
      {canManage ? (
        <IconButton
          label={`Remove ${name} from this rank`}
          size="sm"
          className="text-muted-foreground"
          loading={mutation.isPending}
          onClick={() =>
            confirm({
              title: `Remove ${name} from ${rank.name}?`,
              description: lossNote,
              confirmLabel: "Remove from rank",
              destructive: true,
              onConfirm: handleRemove
            })
          }
        >
          <UserMinus />
        </IconButton>
      ) : null}
      {dialog}
    </li>
  );
}

function PromoteControl({ rankId, candidates }: { rankId: string; candidates: RankCandidate[] }) {
  const { toast } = useToast();
  const promote = useSetRank();
  const [selected, setSelected] = useState("");

  function handlePromote() {
    if (!selected) return;
    promote.mutate({ membershipId: selected, from: null, to: rankId }, {
      onSuccess: () => {
        toast({ title: "Rank given", variant: "success" });
        setSelected("");
      },
      onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
    });
  }

  return (
    <div className="flex items-center gap-2">
      <Combobox
        className="min-w-0 flex-1"
        options={candidates.map(memberOption)}
        value={selected}
        onChange={setSelected}
        placeholder="Choose a member"
        searchPlaceholder="Search members"
        emptyText="Nobody matches"
        aria-label="Member to give this rank"
      />
      <Button variant="secondary" onClick={handlePromote} loading={promote.isPending} disabled={!selected}>
        Give rank
      </Button>
    </div>
  );
}

/** A member in a `Combobox`: found by name or Roblox username. */
function memberOption(candidate: RankCandidate) {
  const name = nameOf(candidate);
  const { robloxUsername } = candidate.account;
  return {
    value: candidate.membership.id,
    label: robloxUsername ? `${name} (${robloxUsername})` : name,
    icon: <MemberAvatar account={candidate.account} name={name} size="sm" />
  };
}
