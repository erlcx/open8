import { useEffect, useState, type ReactNode } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  BadgeCheck,
  Car,
  Contact,
  Fingerprint,
  Gavel,
  Pencil,
  Plus,
  ReceiptText,
  ScrollText,
  Search
} from "lucide-react";
import {
  Badge,
  Button,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
  EntityIcon,
  ErrorState,
  Input,
  LoadingState,
  PanelToolbar,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger
} from "@open8/ui";
import type { CadModule } from "@open8/types";

import { api, type CadAccess, type CivilianProfile, type LeoRecordType } from "../../lib/api";
import type { SurfaceProps } from "../../lib/surfaces";
import { errorMessage } from "@open8/api-client";
import { canUseModule } from "../../lib/modules";
import { useDebounced } from "../../lib/use-debounced";
import { ActivityFeed } from "../workspace/activity-feed";
import { PanelHeaderSlot } from "../workspace/panel-header-slot";
import { PanelEmpty, SectionEmpty } from "../workspace/section";
import { useLiveState } from "../workspace/live-state";
import { useSurfaceTarget, useWorkspace } from "../workspace/workspace-context";
import { CivilianForm } from "./civilian-form-dialog";
import { VehicleForm } from "./vehicle-form-dialog";
import { openVehicle } from "./vehicles-surface";
import { BoloAlerts } from "./bolos-surface";
import { openIssueRecord, openRecordDetail } from "./records-surface";
import { FieldGrid } from "./field-grid";
import { LicenseStatusBadge, MemberStatusBadge, RecordStatusBadge, recordTypeLabel } from "./shared";
import { CivilianPresenceBadge, VehiclePresenceBadge } from "./in-game-badge";

/** The LEO actions an officer can take against a person, each gated by its own
 *  capability + enabled module. This is the officer's "charge this person" flow. */
interface IssueAction {
  type: LeoRecordType;
  label: string;
  icon: ReactNode;
  module: CadModule;
}

const ALL_ISSUE_ACTIONS: readonly IssueAction[] = [
  { type: "citation", label: "Issue citation", icon: <ReceiptText aria-hidden />, module: "citations" },
  { type: "arrest", label: "Log arrest", icon: <Fingerprint aria-hidden />, module: "arrests" },
  { type: "warrant", label: "Issue warrant", icon: <Gavel aria-hidden />, module: "warrants" }
];

/** Filter the issue actions to the ones this member can actually perform. */
function availableIssueActions(access: CadAccess): IssueAction[] {
  const caps = access.capabilities;
  const canDo: Record<LeoRecordType, boolean> = {
    citation: caps.canManageCitations,
    arrest: caps.canManageArrests,
    warrant: caps.canManageWarrants
  };
  return ALL_ISSUE_ACTIONS.filter((action) => canDo[action.type] && canUseModule(access, action.module));
}

/**
 * The civilian (character) lookup panel: community-wide search, then a profile
 * with the owner-configured fields, the owning member's live in-game presence
 * (complementary), and the character's vehicles, licenses, and records. Staff
 * with `cad.civilians.manage` can register / edit on a member's behalf.
 */
type Workspace = ReturnType<typeof useWorkspace>;

/** Open a civilian profile as a floating window (the popup model). Callable from
 *  anywhere (MDT, history, cross-links) without mounting the surface. The name
 *  titles the window, so four open profiles aren't four identical dock chips. */
export function openCivilian(
  ws: Workspace,
  access: CadAccess,
  characterId: string,
  displayName?: string | null
) {
  ws.openFloat({
    dedupeKey: `civilian:${characterId}`,
    title: displayName ? `Civilian · ${displayName}` : "Civilian profile",
    icon: <Contact />,
    w: 620,
    h: 640,
    render: () => (
      <CivilianDetail
        characterId={characterId}
        canManage={access.capabilities.canManageCivilians}
        canViewActivity={access.capabilities.canReadRecords}
      />
    )
  });
}

export function CiviliansSurface({ access }: SurfaceProps) {
  const ws = useWorkspace();
  const canManage = access.capabilities.canManageCivilians;
  const [target, clearTarget] = useSurfaceTarget("civilians");

  // Open a specific civilian when launched from another mounted panel.
  useEffect(() => {
    if (target) {
      openCivilian(ws, access, target);
      clearTarget();
    }
  }, [target, clearTarget, ws, access]);

  return (
    <CivilianSearch
      canManage={canManage}
      onSelect={(id, name) => openCivilian(ws, access, id, name)}
    />
  );
}

function CivilianSearch({
  canManage,
  onSelect
}: {
  canManage: boolean;
  onSelect: (id: string, name?: string) => void;
}) {
  const ws = useWorkspace();
  const [query, setQuery] = useState("");
  const search = useDebounced(query.trim());
  const issueActions = availableIssueActions(ws.access);

  const results = useQuery({
    queryKey: ["cad", "civilians", search],
    queryFn: () => api.searchCivilians(search || undefined),
    // Keeps the current list on screen while a new search resolves, instead of
    // flashing a full-panel spinner on every keystroke.
    placeholderData: keepPreviousData
  });

  return (
    <div className="flex h-full flex-col">
      <PanelHeaderSlot>
        {canManage ? (
          <Button
            size="xs"
            onClick={() =>
              ws.openFloat({
                dedupeKey: "new-civilian",
                title: "Register character",
                icon: <Contact />,
                w: 560,
                h: 600,
                render: (ctl) => (
                  <CivilianForm
                    fields={results.data?.fields ?? []}
                    onSaved={(character) => {
                      ctl.close();
                      onSelect(character.id, character.displayName);
                    }}
                    onCancel={ctl.close}
                  />
                )
              })
            }
          >
            <Plus aria-hidden />
            New civilian
          </Button>
        ) : null}
      </PanelHeaderSlot>

      <PanelToolbar>
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="John Doe, Maria Alvarez…"
            className="h-8 pl-8"
            aria-label="Search civilians"
          />
        </div>
      </PanelToolbar>

      <div className="min-h-0 flex-1 overflow-auto">
        {results.isPending ? (
          <LoadingState label="Searching civilians…" />
        ) : results.isError ? (
          <ErrorState
            title="Couldn't load civilians"
            description={errorMessage(results.error)}
            onRetry={() => void results.refetch()}
          />
        ) : results.data.characters.length === 0 ? (
          <PanelEmpty
            icon={<Contact aria-hidden />}
            title={search ? "No matching civilians" : "No civilians registered"}
            description={
              search
                ? "No registered character matches that name."
                : "Characters registered in this community show up here."
            }
          />
        ) : (
          <ul className="divide-y divide-border">
            {results.data.characters.map((character) => (
              <li key={character.id}>
                <ContextMenu>
                  <ContextMenuTrigger asChild>
                    <button
                      type="button"
                      onClick={() => onSelect(character.id, character.displayName)}
                      className="flex w-full items-center gap-3 px-3 py-2.5 text-left outline-none transition-colors hover:bg-accent focus-visible:bg-accent [[data-density=compact]_&]:py-1.5"
                    >
                      <EntityIcon
                        src={character.idPhotoUrl}
                        alt=""
                        className="size-9 rounded-md"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{character.displayName}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {character.owner.displayName}
                        </span>
                      </span>
                      <CivilianPresenceBadge robloxUserId={character.owner.robloxUserId} />
                    </button>
                  </ContextMenuTrigger>
                  <ContextMenuContent className="min-w-[11rem]">
                    <ContextMenuItem onSelect={() => onSelect(character.id, character.displayName)}>
                      Open profile
                    </ContextMenuItem>
                    <ContextMenuItem onSelect={() => void navigator.clipboard?.writeText(character.displayName)}>
                      Copy name
                    </ContextMenuItem>
                    {issueActions.length > 0 ? (
                      <>
                        <ContextMenuSeparator />
                        {issueActions.map((action) => (
                          <ContextMenuItem
                            key={action.type}
                            onSelect={() =>
                              openIssueRecord(ws, action.type, {
                                id: character.id,
                                displayName: character.displayName
                              })
                            }
                          >
                            {action.label}
                          </ContextMenuItem>
                        ))}
                      </>
                    ) : null}
                  </ContextMenuContent>
                </ContextMenu>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function CivilianDetail({
  characterId,
  canManage,
  canViewActivity
}: {
  characterId: string;
  canManage: boolean;
  canViewActivity: boolean;
}) {
  const ws = useWorkspace();
  const openFloat = ws.openFloat;
  const { state: liveState, status: liveStatus } = useLiveState();
  const issueActions = availableIssueActions(ws.access);

  const profile = useQuery({
    queryKey: ["cad", "civilian", characterId],
    queryFn: () => api.getCivilian(characterId)
  });

  const openRegisterVehicle = () =>
    openFloat({
      dedupeKey: `new-vehicle-for:${characterId}`,
      title: "Register vehicle",
      icon: <Car />,
      w: 540,
      h: 560,
      render: (ctl) => (
        <VehicleForm
          fields={profile.data?.vehicleFields ?? []}
          lockedCharacter={{ id: characterId, displayName: profile.data?.character.displayName ?? "" }}
          onSaved={() => {
            ctl.close();
            void profile.refetch();
          }}
          onCancel={ctl.close}
        />
      )
    });

  return (
    <div className="flex h-full flex-col">
      {canManage && profile.data ? (
        <div className="flex items-center gap-2 border-b border-border p-2">
          <Button
            variant="outline"
            size="xs"
            className="ml-auto"
            onClick={() =>
              openFloat({
                dedupeKey: `edit-civilian:${characterId}`,
                title: `Edit · ${profile.data!.character.displayName}`,
                icon: <Pencil />,
                w: 560,
                h: 600,
                render: (ctl) => (
                  <CivilianForm
                    fields={profile.data!.fields}
                    character={profile.data!.character}
                    onSaved={() => {
                      ctl.close();
                      void profile.refetch();
                    }}
                    onCancel={ctl.close}
                  />
                )
              })
            }
          >
            <Pencil aria-hidden />
            Edit
          </Button>
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-auto">
        {profile.isPending ? (
          <LoadingState label="Loading profile…" />
        ) : profile.isError ? (
          <ErrorState
            title="Couldn't load profile"
            description={errorMessage(profile.error)}
            onRetry={() => void profile.refetch()}
          />
        ) : (
          <div className="space-y-4 p-4">
            <header className="flex items-start gap-3">
              <EntityIcon
                src={profile.data.character.idPhotoUrl}
                alt=""
                className="size-14 rounded-md"
              />
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-lg font-semibold">{profile.data.character.displayName}</h2>
                <p className="truncate text-sm text-muted-foreground">
                  Owner: {profile.data.owner.displayName}
                  {profile.data.owner.robloxUsername ? ` (@${profile.data.owner.robloxUsername})` : ""}
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  <CivilianPresenceBadge robloxUserId={profile.data.owner.robloxUserId} />
                  {profile.data.owner.status !== "active" ? (
                    <MemberStatusBadge status={profile.data.owner.status} />
                  ) : null}
                  <CivilianDangerStrip
                    records={profile.data.records}
                    licenses={profile.data.licenses}
                    wanted={
                      liveStatus === "live" && profile.data.owner.robloxUserId
                        ? liveState?.players.find((p) => p.robloxId === profile.data.owner.robloxUserId)?.wantedLevel ?? 0
                        : 0
                    }
                  />
                </div>
              </div>
            </header>

            <BoloAlerts bolos={profile.data.bolos} />

            <Tabs defaultValue="profile">
              <TabsList>
                <TabsTrigger value="profile">
                  <Contact aria-hidden className="size-4" />
                  Profile
                </TabsTrigger>
                <TabsTrigger value="vehicles">
                  <Car aria-hidden className="size-4" />
                  Vehicles ({profile.data.vehicles.length})
                </TabsTrigger>
                <TabsTrigger value="licenses">
                  <BadgeCheck aria-hidden className="size-4" />
                  Licenses ({profile.data.licenses.length})
                </TabsTrigger>
                <TabsTrigger value="records">
                  <ScrollText aria-hidden className="size-4" />
                  Records ({profile.data.records.length})
                </TabsTrigger>
              </TabsList>

              <TabsContent value="profile">
                <FieldGrid fields={profile.data.fields} values={profile.data.character.values} />
              </TabsContent>

              <TabsContent value="vehicles">
                {canManage ? (
                  <div className="mb-3">
                    <Button size="sm" variant="outline" onClick={openRegisterVehicle}>
                      <Plus aria-hidden />
                      Register vehicle
                    </Button>
                  </div>
                ) : null}
                {profile.data.vehicles.length === 0 ? (
                  <SectionEmpty
                    icon={<Car aria-hidden />}
                    title="No registered vehicles"
                    description={canManage ? "Register one against this character above." : undefined}
                  />
                ) : (
                  <ul className="space-y-2">
                    {profile.data.vehicles.map((vehicle) => (
                      <li key={vehicle.id}>
                        <button
                          type="button"
                          onClick={() => openVehicle(ws, ws.access, vehicle.id, vehicle.plate)}
                          className="flex w-full items-center gap-2 rounded-md border border-border px-3 py-2 text-left outline-none transition-colors hover:bg-accent focus-visible:bg-accent"
                        >
                          <span className="font-mono text-sm font-medium">{vehicle.plate}</span>
                          <VehiclePresenceBadge plate={vehicle.plate} />
                          {vehicle.activeFlags > 0 ? (
                            <Badge variant="destructive">
                              {vehicle.activeFlags} flag{vehicle.activeFlags === 1 ? "" : "s"}
                            </Badge>
                          ) : null}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </TabsContent>

              <TabsContent value="licenses">
                {profile.data.licenses.length === 0 ? (
                  <SectionEmpty
                    icon={<BadgeCheck aria-hidden />}
                    title="No licenses"
                    description="This character holds no licenses in this community."
                  />
                ) : (
                  <ul className="space-y-2">
                    {profile.data.licenses.map((license) => (
                      <li
                        key={license.id}
                        className="flex items-center justify-between rounded-md border border-border px-3 py-2"
                      >
                        <span className="text-sm font-medium">{license.licenseTypeName}</span>
                        <span className="flex items-center gap-2">
                          <LicenseStatusBadge status={license.status} />
                          {license.expiresAt ? (
                            <span className="text-xs text-muted-foreground">
                              exp {new Date(license.expiresAt).toLocaleDateString()}
                            </span>
                          ) : null}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </TabsContent>

              <TabsContent value="records">
                {issueActions.length > 0 ? (
                  <div className="mb-3 flex flex-wrap gap-2">
                    {issueActions.map((action) => (
                      <Button
                        key={action.type}
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          openIssueRecord(ws, action.type, {
                            id: characterId,
                            displayName: profile.data!.character.displayName
                          })
                        }
                      >
                        {action.icon}
                        {action.label}
                      </Button>
                    ))}
                  </div>
                ) : null}
                {profile.data.records.length === 0 ? (
                  <SectionEmpty
                    icon={<ScrollText aria-hidden />}
                    title="No records against this person"
                    description="Citations, arrests and warrants filed against this character appear here."
                  />
                ) : (
                  <ul className="space-y-2">
                    {profile.data.records.map((record) => (
                      <li key={record.id}>
                        <button
                          type="button"
                          onClick={() =>
                            openRecordDetail(
                              ws,
                              ws.access,
                              record.recordType,
                              record.id,
                              profile.data!.character.displayName
                            )
                          }
                          className="flex w-full items-center justify-between rounded-md border border-border px-3 py-2 text-left outline-none transition-colors hover:bg-accent focus-visible:bg-accent"
                        >
                          <span className="text-sm font-medium">{recordTypeLabel(record.recordType)}</span>
                          <span className="flex items-center gap-2">
                            <RecordStatusBadge status={record.status} />
                            <span className="text-xs text-muted-foreground">
                              {new Date(record.occurredAt).toLocaleDateString()}
                            </span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </TabsContent>
            </Tabs>

            <ActivityFeed
              objectType="character"
              objectId={characterId}
              canView={canViewActivity}
            />
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * At-a-glance risk on a civilian: live wanted level, active warrants, and any
 * suspended/revoked licenses — the signals an officer needs before an approach,
 * surfaced in the header instead of buried in tabs.
 */
function CivilianDangerStrip({
  records,
  licenses,
  wanted
}: {
  records: CivilianProfile["records"];
  licenses: CivilianProfile["licenses"];
  wanted: number;
}) {
  const activeWarrants = records.filter((r) => r.recordType === "warrant" && r.status === "active").length;
  const badLicenses = licenses.filter((l) => l.status === "suspended" || l.status === "revoked").length;
  if (activeWarrants === 0 && wanted === 0 && badLicenses === 0) return null;
  return (
    <>
      {wanted > 0 ? <Badge variant="destructive">Wanted {wanted}</Badge> : null}
      {activeWarrants > 0 ? (
        <Badge variant="destructive">
          {activeWarrants} active warrant{activeWarrants === 1 ? "" : "s"}
        </Badge>
      ) : null}
      {badLicenses > 0 ? (
        <Badge variant="warning">
          {badLicenses} license issue{badLicenses === 1 ? "" : "s"}
        </Badge>
      ) : null}
    </>
  );
}
