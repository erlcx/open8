import type { FastifyBaseLogger, FastifyInstance, FastifyRequest } from "fastify";
import { and, count, desc, eq, inArray, isNull, ne } from "drizzle-orm";
import { db, schema, type DbExecutor } from "@open8/db";
import {
  canManageDepartment,
  hasDepartmentPermission,
  hasCommunityPermission
} from "@open8/permissions";
import {
  applicationFormKinds,
  applicationFormStatuses,
  type ApplicationFormKind,
  type ApplicationFormStatus,
  type ApplicationResponseStatus,
  type CommunityAccessMode
} from "@open8/types";

import { getCommunityAccess, requireCommunity, type CommunityAccess } from "../lib/access";
import { accessChanged } from "../lib/access-changed";
import { writeAudit } from "../lib/audit";
import { lockMembership } from "../lib/authority";
import { requireRequestContext, type RequestContext } from "../lib/context";
import { triggerMemberSync } from "../lib/discord-sync";
import { blocked, conflict, forbidden, notFound, validationError } from "../lib/errors";
import {
  createFieldDefinition,
  deleteFieldDefinition,
  ensureFieldDefinition,
  listFieldDefinitions,
  loadFieldDefinitions,
  parseCreateFieldBody,
  parseReorderBody,
  parseUpdateFieldBody,
  reorderFieldDefinitions,
  type FieldScope
} from "../lib/field-definitions";
import {
  isUuid,
  optionalNullableString,
  optionalQueryString,
  optionalUuid,
  parseObject,
  parseValues,
  requiredString,
  requireUuid
} from "../lib/parse";
import { addMember, joinDepartment } from "../lib/membership";
import { normalizeFieldConfig, normalizeFieldValues } from "../lib/record-schema";
import type { TemplateField } from "../lib/templates";
import { uniqueSlug } from "../lib/slug";
import { notifyApplicant, notifyApplicationSubmitted, notifyMemberEvent } from "../lib/discord-notify";
import { changeMemberStatus } from "./members";
import { endRankAssignments, giveRank } from "./ranks";

/** The Drizzle transaction handle (exposes `.query`, `.select`, writes). */
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

type ApplicationForm = typeof schema.applicationForms.$inferSelect;
type ApplicationResponse = typeof schema.applicationResponses.$inferSelect;

interface FormParams {
  formRef: string;
}

interface FormFieldParams extends FormParams {
  fieldId: string;
}

interface ResponseParams {
  responseId: string;
}

interface ResponseListQuery {
  formId?: string;
  status?: string;
  applicantId?: string;
}

/** Non-terminal response statuses — still in the review pipeline. */
const inFlightStatuses: ApplicationResponseStatus[] = ["submitted", "under_review", "interview"];
/** Review-progress statuses a reviewer can move a response to via /status. */
const reviewStatuses: ApplicationResponseStatus[] = ["under_review", "interview"];

export async function registerApplicationRoutes(app: FastifyInstance) {
  // === Forms (staff: build + configure) ====================================

  app.get(
    "/v1/applications",
    async (request: FastifyRequest) => {
      const { access } = await requireApplicationsRead(request);
      const scope = applicationsScope(access, ["cms.applications.review", "cms.applications.edit"]);

      const forms = await db
        .select()
        .from(schema.applicationForms)
        .where(
          and(
            isNull(schema.applicationForms.archivedAt),
            // Department-only reviewers see only their departments' forms.
            scope.all
              ? undefined
              : and(
                  eq(schema.applicationForms.kind, "department"),
                  inArray(schema.applicationForms.targetDepartmentId, scope.departmentIds)
                )
          )
        )
        .orderBy(desc(schema.applicationForms.createdAt));

      const departments = await departmentIdentityMap();
      return {
        forms: forms.map((form) => ({
          ...form,
          targetDepartment: form.targetDepartmentId
            ? departments.get(form.targetDepartmentId) ?? null
            : null
        }))
      };
    }
  );

  app.post(
    "/v1/applications",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      const input = await parseFormBody(request.body, { requireTitle: true });
      if (!canManageFormForDepartment(access, input.kind!, input.targetDepartmentId ?? null)) {
        throw forbidden();
      }

      const form = await db.transaction(async (tx) => {
        const slug = await uniqueSlug(input.title!, (candidate) =>
          formSlugTaken(tx, candidate)
        );

        const [created] = await tx
          .insert(schema.applicationForms)
          .values({
            kind: input.kind!,
            title: input.title!,
            slug,
            description: input.description ?? null,
            targetDepartmentId: input.targetDepartmentId ?? null,
            status: input.status ?? "draft"
          })
          .returning();

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "application",
          action: "application.form_created",
          objectType: "application_form",
          objectId: created.id,
          metadata: { form: created }
        });

        return created;
      });

      return { form: { ...form, fields: [], canEdit: true } };
    }
  );

  /** A ready-made form for joining the community, open straight away and theirs to edit. */
  app.post("/v1/applications/starter", async (request) => {
    const context = await requireRequestContext(request);
    const access = await getCommunityAccess(context);
    if (!canManageFormForDepartment(access, "community", null)) {
      throw forbidden();
    }
    const form = await db.transaction((tx) =>
      createStarterForm(tx, context.account.id, access.community.name)
    );
    return { form };
  });

  app.get(
    "/v1/applications/:formRef",
    async (request: FastifyRequest<{ Params: FormParams }>) => {
      const { access } = await requireApplicationsRead(request);
      const form = await ensureForm(request.params.formRef);
      if (!canReadForm(access, form)) {
        throw forbidden();
      }
      const fields = await listFieldDefinitions(db, formScope(form));
      return { form: { ...form, fields, canEdit: canEditForm(access, form) } };
    }
  );

  app.patch(
    "/v1/applications/:formRef",
    async (request: FastifyRequest<{ Params: FormParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      const current = await ensureForm(request.params.formRef);
      if (!canEditForm(access, current)) {
        throw forbidden();
      }

      const input = await parseFormBody(request.body, {
        requireTitle: false,
        currentKind: current.kind
      });
      if (input.changedFields.length === 0) {
        throw validationError("At least one field must be provided");
      }

      // Only community staff may move a form between departments or change its type.
      if (!hasCommunityPermission(access.subject, "cms.applications.manage")) {
        const kindChanged = input.kind !== undefined && input.kind !== current.kind;
        const departmentChanged =
          input.targetDepartmentProvided &&
          (input.targetDepartmentId ?? null) !== current.targetDepartmentId;
        if (kindChanged || departmentChanged) {
          throw forbidden("Only staff can change a form's type or department.");
        }
      }

      const patch: Partial<typeof schema.applicationForms.$inferInsert> = { updatedAt: new Date() };
      if (input.title !== undefined) {
        patch.title = input.title;
        if (input.title !== current.title) {
          patch.slug = await uniqueSlug(input.title, (candidate) =>
            formSlugTaken(db, candidate, current.id)
          );
        }
      }
      if (input.kind !== undefined) patch.kind = input.kind;
      if (input.descriptionProvided) patch.description = input.description ?? null;
      if (input.targetDepartmentProvided) patch.targetDepartmentId = input.targetDepartmentId ?? null;
      if (input.status !== undefined) patch.status = input.status;

      const form = await db.transaction(async (tx) => {
        const [updated] = await tx
          .update(schema.applicationForms)
          .set(patch)
          .where(eq(schema.applicationForms.id, current.id))
          .returning();

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "application",
          action: "application.form_updated",
          objectType: "application_form",
          objectId: updated.id,
          metadata: { changedFields: input.changedFields, previous: current, next: updated }
        });

        return updated;
      });

      const fields = await listFieldDefinitions(db, formScope(form));
      return { form: { ...form, fields, canEdit: canEditForm(access, form) } };
    }
  );

  app.delete(
    "/v1/applications/:formRef",
    async (request: FastifyRequest<{ Params: FormParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      const current = await ensureForm(request.params.formRef);
      if (!canEditForm(access, current)) {
        throw forbidden();
      }

      await db.transaction(async (tx) => {
        await tx
          .update(schema.applicationForms)
          .set({
            archivedAt: new Date(),
            archivedByAccountId: context.account.id,
            updatedAt: new Date()
          })
          .where(eq(schema.applicationForms.id, current.id));

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "application",
          action: "application.form_archived",
          objectType: "application_form",
          objectId: current.id,
          metadata: { form: current }
        });
      });

      return { ok: true };
    }
  );

  // === Form question schema (same engine as record types / license types) ===

  app.post(
    "/v1/applications/:formRef/fields",
    async (request: FastifyRequest<{ Params: FormParams }>) => {
      const { context, form } = await requireFormManage(request);
      const input = parseCreateFieldBody(request.body);

      const field = await db.transaction(async (tx) => {
        const created = await createFieldDefinition(tx, formScope(form), input);
        await writeFieldAudit(tx, context.account.id, form, { field: created });
        return created;
      });

      return { field };
    }
  );

  app.patch(
    "/v1/applications/:formRef/fields/:fieldId",
    async (request: FastifyRequest<{ Params: FormFieldParams }>) => {
      const { context, form } = await requireFormManage(request);
      const current = await ensureFieldDefinition(db, formScope(form), request.params.fieldId);
      const input = parseUpdateFieldBody(request.body, current.type);
      if (input.changedFields.length === 0) {
        throw validationError("At least one field property must be provided");
      }

      const field = await db.transaction(async (tx) => {
        const [updated] = await tx
          .update(schema.recordFieldDefinitions)
          .set({ ...input.values, updatedAt: new Date() })
          .where(eq(schema.recordFieldDefinitions.id, current.id))
          .returning();
        await writeFieldAudit(tx, context.account.id, form, {
          changedFields: input.changedFields,
          previous: current,
          next: updated
        });
        return updated;
      });

      return { field };
    }
  );

  app.delete(
    "/v1/applications/:formRef/fields/:fieldId",
    async (request: FastifyRequest<{ Params: FormFieldParams }>) => {
      const { context, form } = await requireFormManage(request);
      const current = await ensureFieldDefinition(db, formScope(form), request.params.fieldId);

      await db.transaction(async (tx) => {
        await deleteFieldDefinition(tx, current.id);
        await writeFieldAudit(tx, context.account.id, form, { field: current });
      });

      return { ok: true };
    }
  );

  app.post(
    "/v1/applications/:formRef/fields/reorder",
    async (request: FastifyRequest<{ Params: FormParams }>) => {
      const { context, form } = await requireFormManage(request);
      const orderedIds = parseReorderBody(request.body);

      const fields = await db.transaction(async (tx) => {
        const reordered = await reorderFieldDefinitions(tx, formScope(form), orderedIds);
        await writeFieldAudit(tx, context.account.id, form, { order: orderedIds });
        return reordered;
      });

      return { fields };
    }
  );

  // === Responses (staff: review) ===========================================

  app.get(
    "/v1/application-responses",
    async (request: FastifyRequest<{ Querystring: ResponseListQuery }>) => {
      const { access } = await requireApplicationsRead(request);
      const scope = applicationsScope(access, ["cms.applications.review"]);
      const formFilter = optionalQueryString(request.query.formId, "formId", 36);
      const applicantFilter = optionalQueryString(request.query.applicantId, "applicantId", 36);
      const status = parseResponseStatusQuery(request.query.status);

      const rows = await db
        .select({
          response: schema.applicationResponses,
          form: { id: schema.applicationForms.id, title: schema.applicationForms.title, kind: schema.applicationForms.kind },
          targetDepartment: departmentIdentity,
          account: schema.platformAccounts,
          imageUrl: schema.user.image
        })
        .from(schema.applicationResponses)
        .innerJoin(schema.applicationForms, eq(schema.applicationResponses.formId, schema.applicationForms.id))
        .innerJoin(schema.platformAccounts, eq(schema.applicationResponses.applicantAccountId, schema.platformAccounts.id))
        .leftJoin(schema.departments, eq(schema.applicationForms.targetDepartmentId, schema.departments.id))
        .leftJoin(schema.user, eq(schema.platformAccounts.userId, schema.user.id))
        .where(
          and(
            formFilter ? eq(schema.applicationResponses.formId, requireUuid(formFilter, "formId")) : undefined,
            applicantFilter
              ? eq(
                  schema.applicationResponses.applicantAccountId,
                  requireUuid(applicantFilter, "applicantId")
                )
              : undefined,
            status ? eq(schema.applicationResponses.status, status) : undefined,
            // Department-only reviewers see only their departments' responses.
            scope.all
              ? undefined
              : and(
                  eq(schema.applicationForms.kind, "department"),
                  inArray(schema.applicationForms.targetDepartmentId, scope.departmentIds)
                )
          )
        )
        .orderBy(desc(schema.applicationResponses.submittedAt));

      return {
        responses: rows.map((row) => ({
          ...row.response,
          form: { ...row.form, targetDepartment: row.targetDepartment },
          applicant: serializeAccount(row.account, row.imageUrl)
        }))
      };
    }
  );

  app.get(
    "/v1/application-responses/:responseId",
    async (request: FastifyRequest<{ Params: ResponseParams }>) => {
      const { access } = await requireApplicationsRead(request);
      const { response, form, account, imageUrl } = await ensureResponse(request.params.responseId);
      if (!hasCommunityApplicationsAccess(access) && !canReviewForm(access, form)) {
        throw forbidden();
      }

      const [fields, events, membership] = await Promise.all([
        listFieldDefinitions(db, formScope(form)),
        loadResponseEvents(response.id),
        hasCommunityPermission(access.subject, "cms.members.read") ? findMembership(account.id) : null
      ]);

      return {
        response: {
          ...response,
          applicant: {
            ...serializeAccount(account, imageUrl),
            /** Whether a decision can reach them on Discord. */
            hasDiscord: account.discordUserId !== null,
            /** Their place in the community, for people who may see members. */
            membership: membership ? { slug: membership.slug, status: membership.status } : null
          }
        },
        form: { ...form, fields },
        events,
        // Per-form: reading doesn't imply the caller may decide on it.
        canReview: canReviewForm(access, form) && !isOwnApplication(access, response),
        /** Whether they may also put the applicant on a rank while accepting. */
        canAssignRank:
          form.targetDepartmentId !== null &&
          canManageDepartment(access.subject, "cms.members.manage", form.targetDepartmentId)
      };
    }
  );

  app.post(
    "/v1/application-responses/:responseId/notes",
    async (request: FastifyRequest<{ Params: ResponseParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);

      const body = requiredString(parseObject(request.body).body, "body", 1, 5000);
      const { response, form } = await ensureResponse(request.params.responseId);
      requireReview(access, response, form);

      const event = await db.transaction(async (tx) => {
        const created = await recordResponseEvent(tx, {
          responseId: response.id,
          actorAccountId: context.account.id,
          type: "note",
          body
        });
        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "application",
          action: "application.note_added",
          objectType: "application_response",
          objectId: response.id,
          metadata: { eventId: created.id }
        });
        return created;
      });

      return { event: await resolveEventActor(event) };
    }
  );

  app.post(
    "/v1/application-responses/:responseId/status",
    async (request: FastifyRequest<{ Params: ResponseParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);

      const value = parseObject(request.body);
      const status = parseStatusInput(value.status, reviewStatuses);
      const isInterview = status === "interview";
      const note = optionalNullableString(value.note, "note", 5000) ?? null;
      const message = parseApplicantMessage(value);

      const result = await db.transaction(async (tx) => {
        const { response, form } = await ensureResponseTx(tx, request.params.responseId);
        requireReview(access, response, form);
        if (!inFlightStatuses.includes(response.status)) {
          throw blocked(`This application is already ${response.status}`);
        }
        const updated = await applyStatusChange(tx, context.account.id, response, status, {
          eventType: isInterview ? "interview" : "status_changed",
          body: note,
          message
        });
        return { response: updated, formTitle: form.title };
      });

      if (isInterview) {
        notifyApplicant(access.community, result.response, result.formTitle, request.log);
      }
      return { response: result.response };
    }
  );

  app.post(
    "/v1/application-responses/:responseId/deny",
    async (request: FastifyRequest<{ Params: ResponseParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);

      const value = parseObject(request.body ?? {});
      const result = await applyApplicationDeny(access, request.log, request.params.responseId, {
        reason: optionalNullableString(value.reason, "reason", 1000) ?? null,
        message: parseApplicantMessage(value)
      });
      return { response: result };
    }
  );

  app.post(
    "/v1/application-responses/:responseId/accept",
    async (request: FastifyRequest<{ Params: ResponseParams }>) => acceptResponse(request)
  );

  // === Applicant surface (apply + my applications) =========================

  app.get(
    "/v1/apply",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const community = await requireCommunity();
      const membership = await findMembership(context.account.id);

      const openForms = await db
        .select()
        .from(schema.applicationForms)
        .where(
          and(
            eq(schema.applicationForms.status, "open"),
            isNull(schema.applicationForms.archivedAt)
          )
        )
        .orderBy(desc(schema.applicationForms.createdAt));

      const [memberDepartmentIds, inFlightFormIds] = await Promise.all([
        membership ? activeDepartmentIds(membership.id) : Promise.resolve(new Set<string>()),
        inFlightFormIdsForAccount(context.account.id)
      ]);

      const eligible = openForms.filter((form) => {
        if (inFlightFormIds.has(form.id)) return false;
        return isEligibleToApply(form, membership?.status ?? null, memberDepartmentIds, community.accessMode);
      });

      const departments = await departmentIdentityMap();

      return {
        community: { name: community.name, accessMode: community.accessMode },
        forms: eligible.map((form) => ({
          id: form.id,
          slug: form.slug,
          kind: form.kind,
          title: form.title,
          description: form.description,
          targetDepartment: form.targetDepartmentId
            ? departments.get(form.targetDepartmentId) ?? null
            : null
        }))
      };
    }
  );

  app.get(
    "/v1/apply/:formRef",
    async (request: FastifyRequest<{ Params: FormParams }>) => {
      const context = await requireRequestContext(request);
      const community = await requireCommunity();
      const membership = await findMembership(context.account.id);
      const form = await ensureOpenForm(request.params.formRef);

      const memberDepartmentIds = membership ? await activeDepartmentIds(membership.id) : new Set<string>();
      if (!isEligibleToApply(form, membership?.status ?? null, memberDepartmentIds, community.accessMode)) {
        throw forbidden("You can't apply to this form");
      }
      if ((await inFlightFormIdsForAccount(context.account.id)).has(form.id)) {
        throw conflict("You already have a pending application to this form");
      }

      const fields = await listFieldDefinitions(db, formScope(form));
      return {
        form: {
          id: form.id,
          slug: form.slug,
          kind: form.kind,
          title: form.title,
          description: form.description,
          fields
        }
      };
    }
  );

  app.post(
    "/v1/apply/:formRef",
    async (request: FastifyRequest<{ Params: FormParams }>) => {
      const context = await requireRequestContext(request);
      const community = await requireCommunity();
      const membership = await findMembership(context.account.id);
      await refuseWhilePreviewing(context, membership);
      const form = await ensureOpenForm(request.params.formRef);

      const memberDepartmentIds = membership ? await activeDepartmentIds(membership.id) : new Set<string>();
      if (!isEligibleToApply(form, membership?.status ?? null, memberDepartmentIds, community.accessMode)) {
        throw forbidden("You can't apply to this form");
      }

      const response = await db.transaction(async (tx) => {
        const existing = await tx.query.applicationResponses.findFirst({
          where: and(
            eq(schema.applicationResponses.formId, form.id),
            eq(schema.applicationResponses.applicantAccountId, context.account.id)
          )
        });
        if (existing && inFlightStatuses.includes(existing.status)) {
          throw conflict("You already have a pending application to this form");
        }

        const definitions = await loadFieldDefinitions(tx, formScope(form));
        const values = normalizeFieldValues(definitions, parseValues(parseObject(request.body)));

        const [created] = await tx
          .insert(schema.applicationResponses)
          .values({
            formId: form.id,
            applicantAccountId: context.account.id,
            status: "submitted",
            values
          })
          .returning();

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "application",
          action: "application.submitted",
          objectType: "application_response",
          objectId: created.id,
          metadata: { formId: form.id }
        });

        return created;
      });

      notifyApplicationSubmitted(
        community,
        {
          responseId: response.id,
          formId: form.id,
          formTitle: form.title,
          applicantName:
            context.account.displayName ?? context.account.robloxUsername ?? "Someone",
          targetDepartmentId: form.targetDepartmentId
        },
        request.log
      );

      return { response };
    }
  );

  app.get(
    "/v1/my-applications",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);

      const rows = await db
        .select({
          response: schema.applicationResponses,
          form: { id: schema.applicationForms.id, title: schema.applicationForms.title, kind: schema.applicationForms.kind }
        })
        .from(schema.applicationResponses)
        .innerJoin(schema.applicationForms, eq(schema.applicationResponses.formId, schema.applicationForms.id))
        .where(eq(schema.applicationResponses.applicantAccountId, context.account.id))
        .orderBy(desc(schema.applicationResponses.submittedAt));

      return {
        responses: rows.map((row) => ({
          id: row.response.id,
          status: row.response.status,
          submittedAt: row.response.submittedAt,
          decidedAt: row.response.decidedAt,
          message: row.response.applicantMessage,
          form: row.form
        }))
      };
    }
  );

  app.post(
    "/v1/my-applications/:responseId/withdraw",
    async (request: FastifyRequest<{ Params: ResponseParams }>) => {
      const context = await requireRequestContext(request);
      await refuseWhilePreviewing(context, await findMembership(context.account.id));

      const result = await db.transaction(async (tx) => {
        const { response } = await ensureResponseTx(tx, request.params.responseId);
        if (response.applicantAccountId !== context.account.id) {
          throw notFound("Application was not found");
        }
        if (!inFlightStatuses.includes(response.status)) {
          throw blocked(`This application is already ${response.status}`);
        }

        const now = new Date();
        const [updated] = await tx
          .update(schema.applicationResponses)
          .set({ status: "withdrawn", decidedAt: now, updatedAt: now })
          .where(eq(schema.applicationResponses.id, response.id))
          .returning();

        await recordResponseEvent(tx, {
          responseId: response.id,
          actorAccountId: context.account.id,
          type: "decision",
          metadata: { decision: "withdrawn", byApplicant: true }
        });

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "application",
          action: "application.withdrawn",
          objectType: "application_response",
          objectId: response.id,
          metadata: { formId: response.formId, byApplicant: true }
        });

        return updated;
      });

      return { response: result };
    }
  );
}

// === acceptance (the assignment-bearing decision) ==========================

async function acceptResponse(request: FastifyRequest<{ Params: ResponseParams }>) {
  const context = await requireRequestContext(request);
  const access = await getCommunityAccess(context);
  const input = parseAcceptBody(request.body);
  return applyApplicationAccept(access, request.log, request.params.responseId, input);
}

/**
 * Deny an application response with the HTTP route's review-permission and
 * in-flight checks. Shared by the response routes and the bot's internal
 * Discord routes; the actor is `access`'s member.
 */
export async function applyApplicationDeny(
  access: CommunityAccess,
  log: FastifyBaseLogger,
  responseId: string,
  { reason = null, message = null }: { reason?: string | null; message?: string | null }
) {
  const actorAccountId = access.membership.accountId;
  const { response, formTitle } = await db.transaction(async (tx) => {
    const { response, form } = await ensureResponseTx(tx, responseId);
    requireReview(access, response, form);
    if (!inFlightStatuses.includes(response.status)) {
      throw blocked(`This application is already ${response.status}`);
    }

    const now = new Date();
    const [updated] = await tx
      .update(schema.applicationResponses)
      .set({
        status: "denied",
        decidedByAccountId: actorAccountId,
        decidedAt: now,
        applicantMessage: message,
        updatedAt: now
      })
      .where(eq(schema.applicationResponses.id, response.id))
      .returning();

    await recordResponseEvent(tx, {
      responseId: response.id,
      actorAccountId,
      type: "decision",
      body: reason,
      metadata: { decision: "denied" }
    });

    await writeAudit(tx, {
      actorAccountId,
      area: "application",
      action: "application.denied",
      objectType: "application_response",
      objectId: response.id,
      reason,
      metadata: { formId: form.id }
    });

    return { response: updated, formTitle: form.title };
  });

  notifyApplicant(access.community, response, formTitle, log);
  return response;
}

/**
 * Accept an application response — the assignment-bearing decision — with the
 * HTTP route's guards (review permission, in-flight check, member capacity,
 * department/rank assignment). Shared by the response routes and the bot's
 * internal Discord routes; the actor is `access`'s member.
 */
export async function applyApplicationAccept(
  access: CommunityAccess,
  log: FastifyBaseLogger,
  responseId: string,
  input: { rankId?: string; reason?: string | null; message?: string | null }
) {
  const actorAccountId = access.membership.accountId;

  const result = await db.transaction(async (tx) => {
    const { response, form } = await ensureResponseTx(tx, responseId);
    requireReview(access, response, form);
    if (!inFlightStatuses.includes(response.status)) {
      throw blocked(`This application is already ${response.status}`);
    }

    const account = await tx.query.platformAccounts.findFirst({
      where: eq(schema.platformAccounts.id, response.applicantAccountId)
    });
    if (!account) {
      throw notFound("Applicant account was not found");
    }

    const existing = await tx.query.communityMemberships.findFirst({
      where: eq(schema.communityMemberships.accountId, account.id)
    });
    let membership = existing && (await lockMembership(tx, existing.id));

    if (form.kind === "department") {
      // Department forms are member-only; the applicant must already be active.
      if (!membership || membership.status !== "active") {
        throw blocked("The applicant must be an active member to join a department");
      }
    } else {
      // Community form: create the membership, or bring back someone who left.
      if (membership?.status === "banned" || membership?.status === "suspended") {
        throw blocked(
          `The applicant is ${membership.status}. Restore them from their member page instead.`
        );
      }
      if (membership && membership.status === "active") {
        throw conflict("The applicant is already a member of this community");
      }
      const now = new Date();
      if (!membership) {
        membership = await addMember(tx, account, {
          actorAccountId,
          action: "member.approved",
          metadata: { via: "application" }
        });
      } else {
        if (!hasCommunityPermission(access.subject, "cms.members.manage")) {
          throw forbidden(
            "The applicant was a member before. Only someone who can manage members can bring them back."
          );
        }
        ({ membership } = await changeMemberStatus(
          tx,
          access,
          membership.id,
          "active",
          "member.approved",
          input.reason ?? undefined
        ));
        // They rejoin as a new member, without the ranks and departments they had.
        await endRankAssignments(
          tx,
          actorAccountId,
          eq(schema.memberRankAssignments.membershipId, membership.id)
        );
        await tx
          .update(schema.memberDepartmentAssignments)
          .set({ removedAt: now, removedByAccountId: actorAccountId })
          .where(
            and(
              eq(schema.memberDepartmentAssignments.membershipId, membership.id),
              isNull(schema.memberDepartmentAssignments.removedAt)
            )
          );
      }
    }

    // Department + rank assignment for department forms.
    let assignedDepartmentId: string | null = null;
    let assignedRankId: string | null = null;
    if (form.kind === "department" && form.targetDepartmentId) {
      const department = await tx.query.departments.findFirst({
        where: and(
          eq(schema.departments.id, form.targetDepartmentId),
          isNull(schema.departments.archivedAt)
        )
      });
      if (!department) {
        throw blocked("This form's target department no longer exists");
      }
      assignedDepartmentId = department.id;
      await joinDepartment(tx, actorAccountId, department.id, membership.id);

      if (input.rankId) {
        const rank = await tx.query.ranks.findFirst({
          where: and(eq(schema.ranks.id, input.rankId), isNull(schema.ranks.archivedAt))
        });
        if (!rank || rank.departmentId !== department.id) {
          throw validationError("The chosen rank doesn't belong to this form's department");
        }
        await giveRank(tx, access, rank.id, membership.id, input.reason ?? undefined);
        assignedRankId = rank.id;
      }

      await writeAudit(tx, {
        actorAccountId,
        area: "department",
        action: "department.updated",
        objectType: "department",
        objectId: department.id,
        metadata: { change: "member_assigned", via: "application", membershipId: membership.id, rankId: assignedRankId }
      });
    }

    const now = new Date();
    const [updated] = await tx
      .update(schema.applicationResponses)
      .set({
        status: "accepted",
        decidedByAccountId: actorAccountId,
        decidedAt: now,
        resultMembershipId: membership.id,
        applicantMessage: input.message ?? null,
        updatedAt: now
      })
      .where(eq(schema.applicationResponses.id, response.id))
      .returning();

    await recordResponseEvent(tx, {
      responseId: response.id,
      actorAccountId,
      type: "decision",
      body: input.reason,
      metadata: { decision: "accepted", membershipId: membership.id }
    });

    await writeAudit(tx, {
      actorAccountId,
      area: "application",
      action: "application.accepted",
      objectType: "application_response",
      objectId: response.id,
      reason: input.reason,
      metadata: {
        formId: form.id,
        membershipId: membership.id,
        departmentId: assignedDepartmentId,
        rankId: assignedRankId
      }
    });

    // Mirror the decision onto the member's own application history.
    await tx
      .update(schema.communityMemberships)
      .set({
        applicationHistory: [
          ...membership.applicationHistory,
          {
            formId: form.id,
            formTitle: form.title,
            responseId: response.id,
            decision: "accepted",
            decidedAt: now.toISOString()
          }
        ],
        updatedAt: now
      })
      .where(eq(schema.communityMemberships.id, membership.id));

    return {
      response: updated,
      membershipId: membership.id,
      formKind: form.kind,
      formTitle: form.title,
      memberName:
        membership.displayName ?? membership.robloxUsername ?? account.displayName ?? "A member"
    };
  });

  triggerMemberSync(result.membershipId, log);
  await accessChanged("application.accepted", log);
  notifyApplicant(access.community, result.response, result.formTitle, log);
  // Community-form accepts add/activate a member — surface that in the log channel.
  if (result.formKind !== "department") {
    notifyMemberEvent(
      access.community,
      {
        action: "member.approved",
        memberName: result.memberName,
        actorAccountId,
        reason: input.reason
      },
      log
    );
  }
  return { response: result.response, membershipId: result.membershipId };
}

// === shared helpers ========================================================

function formScope(form: ApplicationForm): FieldScope {
  return { recordType: "application_form", targetId: form.id };
}

async function requireApplicationsRead(request: FastifyRequest) {
  const context = await requireRequestContext(request);
  const access = await getCommunityAccess(context);
  if (!canAccessApplications(access)) {
    throw forbidden();
  }
  return { context, access };
}

/** Community-wide application access: staff read/manage, or the owner. */
function hasCommunityApplicationsAccess(access: CommunityAccess) {
  return (
    hasCommunityPermission(access.subject, "cms.applications.read") ||
    hasCommunityPermission(access.subject, "cms.applications.manage")
  );
}

type DepartmentApplicationsKey = "cms.applications.review" | "cms.applications.edit";

/** Departments whose ranks grant this caller one of `keys`. */
function departmentIdsWith(access: CommunityAccess, keys: DepartmentApplicationsKey[]): string[] {
  const ids = new Set<string>();
  for (const permission of access.subject.permissions ?? []) {
    if (
      (keys as string[]).includes(permission.key) &&
      permission.scope === "department" &&
      permission.departmentId
    ) {
      ids.add(permission.departmentId);
    }
  }
  return [...ids];
}

/** Whether the caller can reach the applications area at all. */
function canAccessApplications(access: CommunityAccess) {
  return (
    hasCommunityApplicationsAccess(access) ||
    departmentIdsWith(access, ["cms.applications.review", "cms.applications.edit"]).length > 0
  );
}

/**
 * Which forms or responses the caller may read: everything, or those of specific
 * departments. Editing a form doesn't include reading what people answered.
 */
function applicationsScope(
  access: CommunityAccess,
  keys: DepartmentApplicationsKey[]
): { all: true } | { all: false; departmentIds: string[] } {
  if (hasCommunityApplicationsAccess(access)) {
    return { all: true };
  }
  return { all: false, departmentIds: departmentIdsWith(access, keys) };
}

/** How many applications are waiting for a decision this caller could make. */
export async function countWaitingApplications(access: CommunityAccess) {
  const reviewsAll = hasCommunityPermission(access.subject, "cms.applications.manage");
  const [waiting] = await db
    .select({ total: count() })
    .from(schema.applicationResponses)
    .innerJoin(
      schema.applicationForms,
      eq(schema.applicationResponses.formId, schema.applicationForms.id)
    )
    .where(
      and(
        isNull(schema.applicationForms.archivedAt),
        inArray(schema.applicationResponses.status, inFlightStatuses),
        ne(schema.applicationResponses.applicantAccountId, access.membership.accountId),
        reviewsAll
          ? undefined
          : inArray(
              schema.applicationForms.targetDepartmentId,
              departmentIdsWith(access, ["cms.applications.review"])
            )
      )
    );
  return waiting.total;
}

/** Whether the caller may read a specific form. */
function canReadForm(access: CommunityAccess, form: ApplicationForm) {
  if (form.kind === "department" && form.targetDepartmentId) {
    return (
      hasCommunityApplicationsAccess(access) ||
      hasDepartmentPermission(access.subject, "cms.applications.review", form.targetDepartmentId) ||
      hasDepartmentPermission(access.subject, "cms.applications.edit", form.targetDepartmentId)
    );
  }
  return hasCommunityApplicationsAccess(access);
}

/** Whether the caller may decide on (review) a specific form's responses. */
function canReviewForm(access: CommunityAccess, form: ApplicationForm) {
  if (form.kind === "department" && form.targetDepartmentId) {
    return (
      hasCommunityPermission(access.subject, "cms.applications.manage") ||
      hasDepartmentPermission(access.subject, "cms.applications.review", form.targetDepartmentId)
    );
  }
  return hasCommunityPermission(access.subject, "cms.applications.manage");
}

function isOwnApplication(access: CommunityAccess, response: ApplicationResponse) {
  return response.applicantAccountId === access.membership.accountId;
}

function requireReview(
  access: CommunityAccess,
  response: ApplicationResponse,
  form: ApplicationForm
) {
  if (!canReviewForm(access, form)) {
    throw forbidden();
  }
  if (isOwnApplication(access, response)) {
    throw forbidden("You can't review your own application.");
  }
}

/** Whether the caller may build/edit a specific form. */
function canEditForm(access: CommunityAccess, form: ApplicationForm) {
  return canManageFormForDepartment(access, form.kind, form.targetDepartmentId);
}

/** Whether the caller may create/edit a form of the given kind and department. */
function canManageFormForDepartment(
  access: CommunityAccess,
  kind: ApplicationFormKind,
  departmentId: string | null
) {
  if (kind === "department" && departmentId) {
    return (
      hasCommunityPermission(access.subject, "cms.applications.manage") ||
      hasDepartmentPermission(access.subject, "cms.applications.edit", departmentId)
    );
  }
  return hasCommunityPermission(access.subject, "cms.applications.manage");
}

async function requireFormManage(request: FastifyRequest<{ Params: FormParams }>) {
  const context = await requireRequestContext(request);
  const access = await getCommunityAccess(context);
  const form = await ensureForm(request.params.formRef);
  if (!canEditForm(access, form)) {
    throw forbidden();
  }
  return { context, access, form };
}

export async function createStarterForm(
  tx: DbExecutor,
  actorAccountId: string,
  communityName: string
) {
  const title = `Join ${communityName}`;
  const slug = await uniqueSlug(title, (candidate) => formSlugTaken(tx, candidate));
  const [form] = await tx
    .insert(schema.applicationForms)
    .values({ kind: "community", title, slug, status: "open" })
    .returning();
  await tx.insert(schema.recordFieldDefinitions).values(
    STARTER_QUESTIONS.map(({ config = {}, required = true, ...question }, position) => ({
      ...question,
      recordType: "application_form" as const,
      targetId: form.id,
      required,
      config: normalizeFieldConfig(question.type, config),
      position
    }))
  );
  await writeAudit(tx, {
    actorAccountId,
    area: "application",
    action: "application.form_created",
    objectType: "application_form",
    objectId: form.id,
    metadata: { form }
  });
  return form;
}

const STARTER_QUESTIONS: TemplateField[] = [
  { key: "age", label: "How old are you?", type: "number", config: { min: 9, max: 99 } },
  { key: "time_zone", label: "What time zone are you in?", type: "text" },
  {
    key: "experience",
    label: "How long have you played ER:LC?",
    type: "select",
    config: {
      options: [
        { value: "new", label: "I'm new" },
        { value: "months", label: "A few months" },
        { value: "year", label: "About a year" },
        { value: "years", label: "More than a year" }
      ]
    }
  },
  { key: "why", label: "Why do you want to join?", type: "text", config: { multiline: true } },
  {
    key: "other_communities",
    label: "Which other communities have you been in?",
    type: "text",
    config: { multiline: true },
    required: false
  }
];

async function ensureForm(ref: string) {
  const form = await db.query.applicationForms.findFirst({
    where: isUuid(ref) ? eq(schema.applicationForms.id, ref) : eq(schema.applicationForms.slug, ref)
  });
  if (!form || form.archivedAt) {
    throw notFound("Application form was not found");
  }
  return form;
}

async function ensureOpenForm(ref: string) {
  const form = await ensureForm(ref);
  if (form.status !== "open") {
    throw blocked("This application form isn't accepting submissions");
  }
  return form;
}

async function ensureResponse(responseId: string) {
  if (!isUuid(responseId)) {
    throw notFound("Application was not found");
  }
  const [row] = await db
    .select({
      response: schema.applicationResponses,
      form: schema.applicationForms,
      account: schema.platformAccounts,
      imageUrl: schema.user.image
    })
    .from(schema.applicationResponses)
    .innerJoin(schema.applicationForms, eq(schema.applicationResponses.formId, schema.applicationForms.id))
    .innerJoin(schema.platformAccounts, eq(schema.applicationResponses.applicantAccountId, schema.platformAccounts.id))
    .leftJoin(schema.user, eq(schema.platformAccounts.userId, schema.user.id))
    .where(eq(schema.applicationResponses.id, responseId))
    .limit(1);

  if (!row) {
    throw notFound("Application was not found");
  }
  return row;
}

async function ensureResponseTx(tx: Tx, responseId: string) {
  if (!isUuid(responseId)) {
    throw notFound("Application was not found");
  }
  // Locked, so of an accept, a deny, and a withdrawal at the same moment only one counts.
  const [response] = await tx
    .select()
    .from(schema.applicationResponses)
    .where(eq(schema.applicationResponses.id, responseId))
    .for("update");
  if (!response) {
    throw notFound("Application was not found");
  }
  const form = await tx.query.applicationForms.findFirst({
    where: eq(schema.applicationForms.id, response.formId)
  });
  if (!form) {
    throw notFound("Application form was not found");
  }
  return { response, form };
}

async function findMembership(accountId: string) {
  return db.query.communityMemberships.findFirst({
    where: eq(schema.communityMemberships.accountId, accountId)
  });
}

/**
 * These routes also serve people who aren't members, so they don't go through
 * getCommunityAccess, which is what keeps "View as" read-only everywhere else.
 */
async function refuseWhilePreviewing(
  context: RequestContext,
  membership: Awaited<ReturnType<typeof findMembership>>
) {
  if (context.viewAsRankId && membership?.status === "active") {
    await getCommunityAccess(context);
  }
}

/** Whether an account in the given membership state may apply to a form. */
function isEligibleToApply(
  form: ApplicationForm,
  membershipStatus: string | null,
  memberDepartmentIds: Set<string>,
  accessMode: CommunityAccessMode
) {
  const isActiveMember = membershipStatus === "active";
  if (form.kind === "community") {
    // Community "join" forms only exist in `application` mode — `private` is
    // invite-only and `public` is instant self-join, neither uses a join form.
    // For people who aren't members yet, or left. A suspension is lifted, not applied out of.
    if (accessMode !== "application") return false;
    return membershipStatus === null || membershipStatus === "removed";
  }
  // Department forms are for active members not already in the target department.
  if (!isActiveMember || !form.targetDepartmentId) return false;
  return !memberDepartmentIds.has(form.targetDepartmentId);
}

async function activeDepartmentIds(membershipId: string) {
  const rows = await db
    .select({ departmentId: schema.memberDepartmentAssignments.departmentId })
    .from(schema.memberDepartmentAssignments)
    .where(
      and(
        eq(schema.memberDepartmentAssignments.membershipId, membershipId),
        isNull(schema.memberDepartmentAssignments.removedAt)
      )
    );
  return new Set(rows.map((row) => row.departmentId));
}

async function inFlightFormIdsForAccount(accountId: string) {
  const rows = await db
    .select({ formId: schema.applicationResponses.formId, status: schema.applicationResponses.status })
    .from(schema.applicationResponses)
    .where(eq(schema.applicationResponses.applicantAccountId, accountId));
  return new Set(rows.filter((row) => inFlightStatuses.includes(row.status)).map((row) => row.formId));
}

/** What a department is recognised by, for forms that recruit into one. */
const departmentIdentity = {
  name: schema.departments.name,
  shortName: schema.departments.shortName,
  color: schema.departments.color,
  iconUrl: schema.departments.iconUrl
};

async function departmentIdentityMap() {
  const rows = await db
    .select({ id: schema.departments.id, ...departmentIdentity })
    .from(schema.departments)
    .where(isNull(schema.departments.archivedAt));
  return new Map(rows.map(({ id, ...department }) => [id, department]));
}

async function recordResponseEvent(
  tx: Tx,
  input: {
    responseId: string;
    actorAccountId: string;
    type: typeof schema.applicationResponseEvents.$inferInsert.type;
    body?: string | null;
    metadata?: Record<string, unknown>;
  }
) {
  const [event] = await tx
    .insert(schema.applicationResponseEvents)
    .values({
      responseId: input.responseId,
      actorAccountId: input.actorAccountId,
      type: input.type,
      body: input.body ?? null,
      metadata: input.metadata ?? {}
    })
    .returning();
  return event;
}

async function applyStatusChange(
  tx: Tx,
  actorAccountId: string,
  response: typeof schema.applicationResponses.$inferSelect,
  status: ApplicationResponseStatus,
  event: {
    eventType: typeof schema.applicationResponseEvents.$inferInsert.type;
    body: string | null;
    message: string | null;
  }
) {
  const [updated] = await tx
    .update(schema.applicationResponses)
    .set({ status, applicantMessage: event.message, updatedAt: new Date() })
    .where(eq(schema.applicationResponses.id, response.id))
    .returning();

  await recordResponseEvent(tx, {
    responseId: response.id,
    actorAccountId,
    type: event.eventType,
    body: event.body,
    metadata: { from: response.status, to: status }
  });

  await writeAudit(tx, {
    actorAccountId,
    area: "application",
    action: "application.status_changed",
    objectType: "application_response",
    objectId: response.id,
    metadata: { from: response.status, to: status }
  });

  return updated;
}

async function loadResponseEvents(responseId: string) {
  const rows = await db
    .select({ event: schema.applicationResponseEvents, actor: schema.platformAccounts })
    .from(schema.applicationResponseEvents)
    .leftJoin(schema.platformAccounts, eq(schema.applicationResponseEvents.actorAccountId, schema.platformAccounts.id))
    .where(eq(schema.applicationResponseEvents.responseId, responseId))
    .orderBy(desc(schema.applicationResponseEvents.createdAt));

  return rows.map((row) => ({ ...row.event, actor: row.actor ? serializeAccount(row.actor, null) : null }));
}

async function resolveEventActor(event: typeof schema.applicationResponseEvents.$inferSelect) {
  if (!event.actorAccountId) return { ...event, actor: null };
  const actor = await db.query.platformAccounts.findFirst({
    where: eq(schema.platformAccounts.id, event.actorAccountId)
  });
  return { ...event, actor: actor ? serializeAccount(actor, null) : null };
}

function serializeAccount(
  account: typeof schema.platformAccounts.$inferSelect,
  imageUrl: string | null
) {
  return {
    id: account.id,
    displayName: account.displayName,
    robloxUserId: account.robloxUserId,
    robloxUsername: account.robloxUsername,
    imageUrl
  };
}

async function writeFieldAudit(
  tx: Tx,
  actorAccountId: string,
  form: ApplicationForm,
  metadata: Record<string, unknown>
) {
  await writeAudit(tx, {
    actorAccountId,
    area: "application",
    action: "application.form_updated",
    objectType: "application_form",
    objectId: form.id,
    metadata: { change: "question_schema", ...metadata }
  });
}

async function formSlugTaken(tx: DbExecutor, slug: string, excludeId?: string) {
  const existing = await tx.query.applicationForms.findFirst({
    where: and(
      eq(schema.applicationForms.slug, slug),
      excludeId ? ne(schema.applicationForms.id, excludeId) : undefined
    )
  });
  return Boolean(existing);
}

// === request body parsing ==================================================

interface FormBody {
  title?: string;
  kind?: ApplicationFormKind;
  description?: string | null;
  descriptionProvided: boolean;
  targetDepartmentId?: string | null;
  targetDepartmentProvided: boolean;
  status?: ApplicationFormStatus;
  changedFields: string[];
}

async function parseFormBody(
  body: unknown,
  opts: { requireTitle: boolean; currentKind?: ApplicationFormKind }
): Promise<FormBody> {
  const value = parseObject(body);
  const changedFields: string[] = [];

  let title: string | undefined;
  if (opts.requireTitle || value.title !== undefined) {
    title = requiredString(value.title, "title", 2, 120);
    changedFields.push("title");
  }

  let kind: ApplicationFormKind | undefined;
  if (opts.requireTitle || value.kind !== undefined) {
    kind = parseKind(value.kind);
    changedFields.push("kind");
  }
  const effectiveKind = kind ?? opts.currentKind;

  const descriptionProvided = value.description !== undefined;
  const description = descriptionProvided
    ? optionalNullableString(value.description, "description", 2000) ?? null
    : undefined;
  if (descriptionProvided) changedFields.push("description");

  const targetDepartmentProvided = value.targetDepartmentId !== undefined;
  let targetDepartmentId = targetDepartmentProvided
    ? optionalUuid(value.targetDepartmentId, "targetDepartmentId") ?? null
    : undefined;
  if (targetDepartmentProvided) changedFields.push("targetDepartmentId");

  // A community form never targets a department; a department form must.
  if (effectiveKind === "community") {
    targetDepartmentId = targetDepartmentProvided ? null : targetDepartmentId;
  } else if (effectiveKind === "department") {
    const resolved = targetDepartmentProvided ? targetDepartmentId : undefined;
    if (opts.requireTitle && !resolved) {
      throw validationError("A department form requires a targetDepartmentId");
    }
    if (resolved) {
      await ensureDepartmentExists(resolved);
    }
  }

  let status: ApplicationFormStatus | undefined;
  if (value.status !== undefined) {
    status = parseFormStatus(value.status);
    changedFields.push("status");
  }

  return {
    title,
    kind,
    description,
    descriptionProvided,
    targetDepartmentId,
    targetDepartmentProvided,
    status,
    changedFields
  };
}

async function ensureDepartmentExists(departmentId: string) {
  const department = await db.query.departments.findFirst({
    where: and(eq(schema.departments.id, departmentId), isNull(schema.departments.archivedAt))
  });
  if (!department) {
    throw validationError("targetDepartmentId must be a department in this community");
  }
}

interface AcceptBody {
  rankId?: string;
  reason: string | null;
  message: string | null;
}

function parseAcceptBody(body: unknown): AcceptBody {
  const value = parseObject(body ?? {});
  return {
    rankId: optionalUuid(value.rankId, "rankId"),
    reason: optionalNullableString(value.reason, "reason", 1000) ?? null,
    message: parseApplicantMessage(value)
  };
}

/** What the applicant gets to read, unlike the reason and notes staff keep for themselves. */
const parseApplicantMessage = (value: Record<string, unknown>) =>
  optionalNullableString(value.message, "message", 1000) ?? null;

function parseKind(value: unknown): ApplicationFormKind {
  if (typeof value !== "string" || !applicationFormKinds.includes(value as ApplicationFormKind)) {
    throw validationError(`kind must be one of: ${applicationFormKinds.join(", ")}`);
  }
  return value as ApplicationFormKind;
}

function parseFormStatus(value: unknown): ApplicationFormStatus {
  if (typeof value !== "string" || !applicationFormStatuses.includes(value as ApplicationFormStatus)) {
    throw validationError(`status must be one of: ${applicationFormStatuses.join(", ")}`);
  }
  return value as ApplicationFormStatus;
}

function parseStatusInput(value: unknown, allowed: ApplicationResponseStatus[]): ApplicationResponseStatus {
  if (typeof value !== "string" || !allowed.includes(value as ApplicationResponseStatus)) {
    throw validationError(`status must be one of: ${allowed.join(", ")}`);
  }
  return value as ApplicationResponseStatus;
}

function parseResponseStatusQuery(value: unknown): ApplicationResponseStatus | undefined {
  const status = optionalQueryString(value, "status", 20);
  if (status === undefined) return undefined;
  const all: ApplicationResponseStatus[] = [
    "submitted",
    "under_review",
    "interview",
    "accepted",
    "denied",
    "withdrawn"
  ];
  if (!all.includes(status as ApplicationResponseStatus)) {
    throw validationError(`status must be one of: ${all.join(", ")}`);
  }
  return status as ApplicationResponseStatus;
}
