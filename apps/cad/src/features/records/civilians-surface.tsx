import { useEffect, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import {
  Button,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
  PersonAvatar,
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
import { formatDate } from "../../lib/dates";
import { DetailHeader, PanelEmpty, PanelRow, RowList, SectionEmpty } from "../workspace/section";
import { useLiveState } from "../workspace/live-state";
import { useSurfaceTarget, useWorkspace } from "../workspace/workspace-context";
import { CivilianForm } from "./civilian-form-dialog";
import { VehicleForm } from "./vehicle-form-dialog";
import { openVehicle } from "./vehicles-surface";
import { BoloAlerts } from "./bolos-surface";
import { openIssueRecord, openRecordDetail } from "./records-surface";
import { FieldGrid } from "./field-grid";
import {
  DangerBadge,
  DangerNotice,
  LicenseStatus,
  memberStatusLabel,
  RecordStatus,
  recordTypeLabel
} from "./shared";
import { CivilianPresence, VehiclePresence } from "./in-game-badge";

/** The LEO actions an officer can take against a person, each gated by its own
 *  capability + enabled module. This is the officer's "charge this person" flow. */
interface IssueAction {
  type: LeoRecordType;
  label: string;
  module: CadModule;
}

const ALL_ISSUE_ACTIONS: readonly IssueAction[] = [
  { type: "citation", label: "Issue citation", module: "citations" },
  { type: "arrest", label: "Log arrest", module: "arrests" },
  { type: "warrant", label: "Issue warrant", module: "warrants" }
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
    title: displayName ?? "Civilian",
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
                title: "New civilian",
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
            placeholder="Maria Alvarez"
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
            title={search ? "No matching civilians" : "No civilians yet"}
            description={
              search
                ? "Try part of the name."
                : "Characters show up here once members create them."
            }
          />
        ) : (
          <ul>
            {results.data.characters.map((character) => (
              <li key={character.id}>
                <ContextMenu>
                  <ContextMenuTrigger asChild>
                    <PanelRow onClick={() => onSelect(character.id, character.displayName)}>
                      <PersonAvatar name={character.displayName} src={character.idPhotoUrl} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold">{character.displayName}</span>
                        <span className="block truncate text-muted-foreground">
                          Played by {character.owner.displayName}
                        </span>
                      </span>
                      <CivilianPresence robloxUserId={character.owner.robloxUserId} />
                    </PanelRow>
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

  const openEdit = () =>
    openFloat({
      dedupeKey: `edit-civilian:${characterId}`,
      title: `Edit ${profile.data!.character.displayName}`,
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
    });

  return (
    <div className="flex h-full flex-col">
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
            <DetailHeader
              lead={
                <PersonAvatar
                  size="xl"
                  name={profile.data.character.displayName}
                  src={profile.data.character.idPhotoUrl}
                />
              }
              title={profile.data.character.displayName}
              meta={
                <>
                  Played by {profile.data.owner.displayName}
                  {profile.data.owner.status !== "active"
                    ? ` (${memberStatusLabel(profile.data.owner.status).toLowerCase()})`
                    : ""}
                </>
              }
              actions={
                <>
                  <CivilianPresence robloxUserId={profile.data.owner.robloxUserId} />
                  {canManage ? (
                    <Button variant="outline" size="sm" onClick={openEdit}>
                      Edit
                    </Button>
                  ) : null}
                </>
              }
            />

            <CivilianWarnings
              profile={profile.data}
              wanted={
                liveStatus === "live" && profile.data.owner.robloxUserId
                  ? liveState?.players.find((p) => p.robloxId === profile.data.owner.robloxUserId)
                      ?.wantedLevel ?? 0
                  : 0
              }
            />

            <BoloAlerts bolos={profile.data.bolos} />

            <Tabs defaultValue="profile">
              <TabsList>
                <TabsTrigger value="profile">
                  Profile
                </TabsTrigger>
                <TabsTrigger value="vehicles">
                  Vehicles ({profile.data.vehicles.length})
                </TabsTrigger>
                <TabsTrigger value="licenses">
                  Licenses ({profile.data.licenses.length})
                </TabsTrigger>
                <TabsTrigger value="records">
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
                      Register vehicle
                    </Button>
                  </div>
                ) : null}
                {profile.data.vehicles.length === 0 ? (
                  <SectionEmpty>No vehicles.</SectionEmpty>
                ) : (
                  <ul className="-mx-4">
                    {profile.data.vehicles.map((vehicle) => (
                      <li key={vehicle.id}>
                        <PanelRow onClick={() => openVehicle(ws, ws.access, vehicle.id, vehicle.plate)}>
                          <span className="flex-1 text-callsign">{vehicle.plate}</span>
                          <VehiclePresence plate={vehicle.plate} />
                          {vehicle.activeFlags > 0 ? (
                            <DangerBadge>
                              {vehicle.activeFlags === 1 ? "Flagged" : `${vehicle.activeFlags} flags`}
                            </DangerBadge>
                          ) : null}
                        </PanelRow>
                      </li>
                    ))}
                  </ul>
                )}
              </TabsContent>

              <TabsContent value="licenses">
                {profile.data.licenses.length === 0 ? (
                  <SectionEmpty>No licenses.</SectionEmpty>
                ) : (
                  <RowList>
                    {profile.data.licenses.map((license) => (
                      <li key={license.id} className="flex items-center gap-3 py-2 text-sm">
                        <span className="min-w-0 flex-1 truncate font-semibold">
                          {license.licenseTypeName}
                        </span>
                        {license.expiresAt && license.status === "active" ? (
                          <span className="text-muted-foreground">until {formatDate(license.expiresAt)}</span>
                        ) : null}
                        <LicenseStatus status={license.status} />
                      </li>
                    ))}
                  </RowList>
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
                        {action.label}
                      </Button>
                    ))}
                  </div>
                ) : null}
                {profile.data.records.length === 0 ? (
                  <SectionEmpty>No records.</SectionEmpty>
                ) : (
                  <ul className="-mx-4">
                    {profile.data.records.map((record) => (
                      <li key={record.id}>
                        <PanelRow
                          onClick={() =>
                            openRecordDetail(
                              ws,
                              ws.access,
                              record.recordType,
                              record.id,
                              profile.data!.character.displayName
                            )
                          }
                        >
                          <span className="flex-1 font-semibold">
                            {recordTypeLabel(record.recordType)}
                          </span>
                          <RecordStatus type={record.recordType} status={record.status} />
                          <span className="w-24 text-right text-muted-foreground">
                            {formatDate(record.occurredAt)}
                          </span>
                        </PanelRow>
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
 * What an officer needs to know before walking up: active warrants, the live wanted level,
 * and licenses that aren't valid. Shown above the tabs, never inside one.
 */
function CivilianWarnings({ profile, wanted }: { profile: CivilianProfile; wanted: number }) {
  const ws = useWorkspace();
  const warrants = profile.records.filter(
    (record) => record.recordType === "warrant" && record.status === "active"
  );
  const licenses = profile.licenses.filter((license) => license.status !== "active");

  return (
    <>
      {warrants.map((warrant) => (
        <DangerNotice
          key={warrant.id}
          title="Active warrant"
          onOpen={() =>
            openRecordDetail(ws, ws.access, "warrant", warrant.id, profile.character.displayName)
          }
        >
          <p>Issued {formatDate(warrant.occurredAt)}</p>
        </DangerNotice>
      ))}
      {wanted > 0 ? <DangerNotice title={`Wanted level ${wanted} in the game`} /> : null}
      {licenses.length > 0 ? (
        <p className="flex flex-wrap items-center gap-2 text-sm">
          {licenses.map((license) => (
            <span key={license.id} className="inline-flex items-center gap-2">
              {license.licenseTypeName} <LicenseStatus status={license.status} />
            </span>
          ))}
        </p>
      ) : null}
    </>
  );
}
