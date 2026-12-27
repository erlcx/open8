import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronsUpDown } from "lucide-react";
import {
  Button,
  cn,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  PersonAvatar,
  Popover,
  PopoverContent,
  PopoverTrigger,
  useFieldControlProps
} from "@open8/ui";

import { api, type CharacterName, type OwnerSummary, type VehicleSummary } from "../../lib/api";
import { errorMessage } from "@open8/api-client";
import { useDebounced } from "../../lib/use-debounced";

interface PickerItem<T> {
  value: string;
  label: string;
  sublabel?: string | null;
  icon?: ReactNode;
  data: T;
}

interface AsyncPickerProps<T> {
  selectedValue: string | null;
  selectedLabel: string | null;
  placeholder: string;
  emptyText: string;
  queryKey: unknown[];
  fetchItems: (search: string) => Promise<PickerItem<T>[]>;
  onSelect: (data: T) => void;
}

function AsyncPicker<T>({
  selectedValue,
  selectedLabel,
  placeholder,
  emptyText,
  queryKey,
  fetchItems,
  onSelect
}: AsyncPickerProps<T>) {
  const fieldProps = useFieldControlProps();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const search = useDebounced(query.trim());

  const items = useQuery({
    queryKey: [...queryKey, search],
    queryFn: () => fetchItems(search),
    enabled: open
  });

  return (
    <Popover modal open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          {...fieldProps}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className="w-full justify-between font-normal"
        >
          <span className={cn("truncate", !selectedLabel && "text-muted-foreground")}>
            {selectedLabel ?? placeholder}
          </span>
          <ChevronsUpDown aria-hidden className="size-4 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput value={query} onValueChange={setQuery} placeholder="Search" />
          <CommandList>
            {items.isPending ? (
              <div className="px-3 py-4 text-sm text-muted-foreground">Searching…</div>
            ) : items.isError ? (
              <p className="px-3 py-4 text-sm text-destructive">{errorMessage(items.error)}</p>
            ) : (items.data?.length ?? 0) === 0 ? (
              <CommandEmpty>{emptyText}</CommandEmpty>
            ) : (
              <CommandGroup>
                {items.data!.map((item) => (
                  <CommandItem
                    key={item.value}
                    value={item.value}
                    onSelect={() => {
                      onSelect(item.data);
                      setOpen(false);
                    }}
                  >
                    <Check
                      aria-hidden
                      className={`size-4 ${item.value === selectedValue ? "opacity-100" : "opacity-0"}`}
                    />
                    {item.icon}
                    <span className="flex flex-col">
                      <span>{item.label}</span>
                      {item.sublabel ? (
                        <span className="text-xs text-muted-foreground">{item.sublabel}</span>
                      ) : null}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/** Pick an active community member (for "create a character on a member's behalf"). */
export function MemberPicker({
  value,
  onChange
}: {
  value: OwnerSummary | null;
  onChange: (member: OwnerSummary) => void;
}) {
  return (
    <AsyncPicker<OwnerSummary>
      selectedValue={value?.membershipId ?? null}
      selectedLabel={value?.displayName ?? null}
      placeholder="Choose a member"
      emptyText="No matching members."
      queryKey={["cad", "member-picker"]}
      fetchItems={async (search) => {
        const members = await api.searchMembers(search || undefined);
        return members.map((member) => ({
          value: member.membershipId,
          label: member.displayName,
          sublabel: member.robloxUsername,
          data: member
        }));
      }}
      onSelect={onChange}
    />
  );
}

/** Pick a character (who a record, BOLO or vehicle is about). */
export function CharacterPicker({
  value,
  onChange
}: {
  value: CharacterName | null;
  onChange: (character: CharacterName) => void;
}) {
  return (
    <AsyncPicker<CharacterName>
      selectedValue={value?.id ?? null}
      selectedLabel={value?.displayName ?? null}
      placeholder="Choose a character"
      emptyText="No matching characters."
      queryKey={["cad", "character-picker"]}
      fetchItems={async (search) => {
        const characters = await api.findCharacters(search || undefined);
        return characters.map((character) => ({
          value: character.id,
          label: character.displayName,
          sublabel: character.playedBy,
          icon: <PersonAvatar name={character.displayName} src={character.idPhotoUrl} size="sm" />,
          data: character
        }));
      }}
      onSelect={onChange}
    />
  );
}

/** Pick a registered vehicle by plate (for a vehicle BOLO). */
export function VehiclePicker({
  value,
  onChange
}: {
  value: VehicleSummary | null;
  onChange: (vehicle: VehicleSummary) => void;
}) {
  return (
    <AsyncPicker<VehicleSummary>
      selectedValue={value?.id ?? null}
      selectedLabel={value ? `${value.plate}, ${value.character.displayName}` : null}
      placeholder="Choose a vehicle"
      emptyText="No matching vehicles."
      queryKey={["cad", "vehicle-picker"]}
      fetchItems={async (search) => {
        const result = await api.searchVehicles({ plate: search || undefined });
        return result.vehicles.map((vehicle) => ({
          value: vehicle.id,
          label: vehicle.plate,
          sublabel: vehicle.character.displayName,
          data: vehicle
        }));
      }}
      onSelect={onChange}
    />
  );
}
