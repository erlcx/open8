import type { ReactNode } from "react";
import { Button, Card, CommunityCrest, Stack } from "@open8/ui";

import type { CommunityProfile } from "../../lib/api";

/** The community as someone outside sees it, with what they can do next. */
export function CommunityCard({
  community,
  children
}: {
  community: Pick<CommunityProfile, "name" | "description" | "logoUrl" | "bannerUrl">;
  children: ReactNode;
}) {
  return (
    <Card className="mx-auto max-w-xl">
      {community.bannerUrl ? (
        <img src={community.bannerUrl} alt="" className="h-36 w-full object-cover" />
      ) : null}
      <Stack gap="lg" className="p-6">
        <div className="flex items-center gap-4">
          <CommunityCrest
            name={community.name}
            logoUrl={community.logoUrl}
            className="size-14 rounded-lg text-2xl"
          />
          <h1 className="min-w-0 break-words text-2xl font-bold leading-[30px]">{community.name}</h1>
        </div>
        {community.description ? <p className="text-sm">{community.description}</p> : null}
        {children}
      </Stack>
    </Card>
  );
}

export function NextStep({
  title,
  description,
  action
}: {
  title: ReactNode;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border pt-5">
      <div className="min-w-0 flex-1 basis-56">
        <h2 className="font-sans text-base font-semibold">{title}</h2>
        {description ? <p className="mt-0.5 text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

/** Where to find staff, for people who can't get any further here. */
export function DiscordButton({ url }: { url: string | null }) {
  if (!url) return null;
  return (
    <Button asChild variant="secondary" className="shrink-0">
      <a href={url} target="_blank" rel="noreferrer">
        Open Discord
      </a>
    </Button>
  );
}
