import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus, Trash2, Zap } from "lucide-react";
import type { RadioChannelAccessSubject } from "@openten8/types";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  IconButton,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  useToast
} from "@openten8/ui";

import { api, type AccessRuleInput, type RadioChannelNode } from "../../../lib/api";
import { radioKeys } from "../../../lib/radio";
import { useRadioActions } from "../../../lib/actions";
import { errorMessage, isForbidden } from "@openten8/api-client";

interface AccessRulesDialogProps {
  channel: RadioChannelNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface DraftRule {
  key: string;
  subjectType: RadioChannelAccessSubject;
  subjectId: string | null;
  canJoin: boolean;
  canSpeak: boolean;
  priority: boolean;
}

let ruleSeq = 0;
function newRule(): DraftRule {
  ruleSeq += 1;
  return {
    key: `rule-${ruleSeq}`,
    subjectType: "everyone",
    subjectId: null,
    canJoin: true,
    canSpeak: false,
    priority: false
  };
}

/** Edit a channel's access rules in place (radio.channels.manage). */
export function AccessRulesDialog({ channel, open, onOpenChange }: AccessRulesDialogProps) {
  const actions = useRadioActions();
  const { toast } = useToast();

  const departments = useQuery({
    queryKey: radioKeys.departments(),
    queryFn: () => api.listDepartments(),
    enabled: open,
    retry: false
  });
  const ranks = useQuery({
    queryKey: radioKeys.ranks(),
    queryFn: () => api.listRanks(),
    enabled: open,
    retry: false
  });

  // A radio-only manager may lack CMS department/rank read; degrade to "everyone".
  const subjectsBlocked = isForbidden(departments.error) || isForbidden(ranks.error);

  const [rules, setRules] = useState<DraftRule[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setRules(
      (channel.accessRules ?? []).map((rule) => ({
        key: rule.id,
        subjectType: rule.subjectType,
        subjectId: rule.subjectId,
        canJoin: rule.canJoin,
        canSpeak: rule.canSpeak,
        priority: rule.priority
      }))
    );
    setError(null);
  }, [open, channel.accessRules]);

  const rankOptions = useMemo(() => (ranks.data ?? []).filter((rank) => rank.systemKey !== "owner"), [ranks.data]);

  function patch(key: string, next: Partial<DraftRule>) {
    setRules((prev) => prev.map((rule) => (rule.key === key ? { ...rule, ...next } : rule)));
  }

  function changeSubjectType(key: string, subjectType: RadioChannelAccessSubject) {
    patch(key, { subjectType, subjectId: null });
  }

  async function handleSave() {
    // Every department/rank rule needs a chosen subject.
    if (rules.some((rule) => rule.subjectType !== "everyone" && !rule.subjectId)) {
      setError("Pick a department or rank for every rule.");
      return;
    }
    setSubmitting(true);
    setError(null);
    const payload: AccessRuleInput[] = rules.map((rule) => ({
      subjectType: rule.subjectType,
      subjectId: rule.subjectType === "everyone" ? null : rule.subjectId,
      // Speak implies join (the API enforces this too).
      canJoin: rule.canJoin || rule.canSpeak,
      canSpeak: rule.canSpeak,
      // Priority is meaningless without speech, and the API rejects the pair.
      priority: rule.canSpeak && rule.priority
    }));
    try {
      await actions.setAccessRules(channel.id, payload);
      toast({ title: "Access rules saved", variant: "success" });
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Access — {channel.name}</DialogTitle>
          <DialogDescription>
            With no rules, the channel is open to everyone in the community. Add rules to restrict
            joining or speaking to specific departments or ranks. A priority speaker ducks
            everyone else on an open channel and takes the floor on a one-at-a-time channel.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-4">
          {error ? (
            <Alert variant="destructive">
              <AlertTitle>Couldn't save the rules</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}

          {rules.length === 0 ? (
            <p className="rounded-md border border-border px-3 py-6 text-center text-sm text-muted-foreground">
              Open to the whole community.
            </p>
          ) : (
            <div className="space-y-2">
              <div className="grid grid-cols-[1fr_auto_auto_auto_auto] items-center gap-2 px-1 text-xs font-medium text-muted-foreground">
                <span>Who</span>
                <span className="w-12 text-center">Join</span>
                <span className="w-12 text-center">Speak</span>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="flex w-12 cursor-help items-center justify-center gap-0.5">
                      <Zap className="size-3" aria-hidden />
                      Prio
                    </span>
                  </TooltipTrigger>
                  <TooltipContent>
                    Priority speaker: ducks others on an open channel, takes the floor on a
                    one-at-a-time channel.
                  </TooltipContent>
                </Tooltip>
                <span className="w-8" />
              </div>
              {rules.map((rule) => (
                <div key={rule.key} className="grid grid-cols-[1fr_auto_auto_auto_auto] items-center gap-2">
                  <div className="flex min-w-0 gap-2">
                    <Select
                      value={rule.subjectType}
                      onValueChange={(value) => changeSubjectType(rule.key, value as RadioChannelAccessSubject)}
                    >
                      <SelectTrigger className="w-32 shrink-0">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="everyone">Everyone</SelectItem>
                        <SelectItem value="department" disabled={subjectsBlocked}>
                          Department
                        </SelectItem>
                        <SelectItem value="rank" disabled={subjectsBlocked}>
                          Rank
                        </SelectItem>
                      </SelectContent>
                    </Select>

                    {rule.subjectType === "department" ? (
                      <Select
                        value={rule.subjectId ?? ""}
                        onValueChange={(value) => patch(rule.key, { subjectId: value })}
                      >
                        <SelectTrigger className="min-w-0 flex-1">
                          <SelectValue placeholder="Select department" />
                        </SelectTrigger>
                        <SelectContent>
                          {(departments.data ?? []).map((department) => (
                            <SelectItem key={department.id} value={department.id}>
                              {department.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : rule.subjectType === "rank" ? (
                      <Select
                        value={rule.subjectId ?? ""}
                        onValueChange={(value) => patch(rule.key, { subjectId: value })}
                      >
                        <SelectTrigger className="min-w-0 flex-1">
                          <SelectValue placeholder="Select rank" />
                        </SelectTrigger>
                        <SelectContent>
                          {rankOptions.map((rank) => (
                            <SelectItem key={rank.id} value={rank.id}>
                              {rank.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : null}
                  </div>

                  <div className="flex w-12 justify-center">
                    <Checkbox
                      checked={rule.canJoin || rule.canSpeak}
                      disabled={rule.canSpeak}
                      onCheckedChange={(checked) => patch(rule.key, { canJoin: checked === true })}
                      aria-label="Can join"
                    />
                  </div>
                  <div className="flex w-12 justify-center">
                    <Checkbox
                      checked={rule.canSpeak}
                      onCheckedChange={(checked) =>
                        patch(rule.key, {
                          canSpeak: checked === true,
                          canJoin: checked === true ? true : rule.canJoin,
                          // Dropping the speak grant drops priority with it.
                          priority: checked === true ? rule.priority : false
                        })
                      }
                      aria-label="Can speak"
                    />
                  </div>
                  <div className="flex w-12 justify-center">
                    <Checkbox
                      checked={rule.priority}
                      disabled={!rule.canSpeak}
                      onCheckedChange={(checked) => patch(rule.key, { priority: checked === true })}
                      aria-label="Priority speaker"
                    />
                  </div>
                  <IconButton
                    type="button"
                    variant="ghost"
                    size="sm"
                    label="Remove rule"
                    onClick={() => setRules((prev) => prev.filter((r) => r.key !== rule.key))}
                  >
                    <Trash2 aria-hidden />
                  </IconButton>
                </div>
              ))}
            </div>
          )}

          {subjectsBlocked ? (
            <p className="text-xs text-muted-foreground">
              You can add community-wide rules here. Restricting to a department or rank needs
              department/rank read access in the CMS.
            </p>
          ) : null}

          <Button type="button" variant="outline" size="sm" onClick={() => setRules((prev) => [...prev, newRule()])}>
            <Plus aria-hidden />
            Add rule
          </Button>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" loading={submitting} onClick={handleSave}>
            Save rules
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
