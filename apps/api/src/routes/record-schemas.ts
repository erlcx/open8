import type { FastifyInstance, FastifyRequest } from "fastify";
import { db, schema } from "@openten8/db";
import { hasCommunityPermission } from "@openten8/permissions";
import type { AuditActionType } from "@openten8/types";

import { getCommunityAccess } from "../lib/access";
import { requireRequestContext } from "../lib/context";
import { blocked, forbidden, notFound, validationError } from "../lib/errors";
import {
  createFieldDefinition,
  deleteFieldDefinition,
  ensureFieldDefinition,
  listFieldDefinitions,
  parseCreateFieldBody,
  parseReorderBody,
  parseUpdateFieldBody,
  reorderFieldDefinitions,
  updateFieldDefinition,
  type FieldScope
} from "../lib/field-definitions";
import { isFirstClassRecordType } from "../lib/record-schema";

interface RecordSchemaParams {
  recordType: string;
}

interface FieldParams extends RecordSchemaParams {
  fieldId: string;
}

export async function registerRecordSchemaRoutes(app: FastifyInstance) {
  app.get(
    "/v1/record-schemas/:recordType",
    async (request: FastifyRequest<{ Params: RecordSchemaParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      const scope = fieldScope(request.params.recordType);

      if (!hasCommunityPermission(access.subject, "cms.records.schema.read")) {
        throw forbidden();
      }

      return { fields: await listFieldDefinitions(db, scope) };
    }
  );

  app.post(
    "/v1/record-schemas/:recordType/fields",
    async (request: FastifyRequest<{ Params: RecordSchemaParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      const scope = fieldScope(request.params.recordType);

      if (!hasCommunityPermission(access.subject, "cms.records.schema.manage")) {
        throw forbidden();
      }

      const input = parseCreateFieldBody(request.body);

      const field = await db.transaction(async (tx) => {
        const created = await createFieldDefinition(tx, scope, input);
        await recordSchemaAudit(tx, {
          actorAccountId: context.account.id,
          fieldId: created.id,
          action: "record_schema.field_created",
          metadata: { recordType: scope.recordType, field: created }
        });
        return created;
      });

      return { field };
    }
  );

  app.patch(
    "/v1/record-schemas/:recordType/fields/:fieldId",
    async (request: FastifyRequest<{ Params: FieldParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      const scope = fieldScope(request.params.recordType);

      if (!hasCommunityPermission(access.subject, "cms.records.schema.manage")) {
        throw forbidden();
      }

      const current = await ensureFieldDefinition(db, scope, request.params.fieldId);
      const input = parseUpdateFieldBody(request.body, current.type);
      if (input.changedFields.length === 0) {
        throw validationError("At least one field property must be provided");
      }

      const field = await db.transaction(async (tx) => {
        const updated = await updateFieldDefinition(tx, current, input.values);
        await recordSchemaAudit(tx, {
          actorAccountId: context.account.id,
          fieldId: updated.id,
          action: "record_schema.field_updated",
          metadata: { recordType: scope.recordType, changedFields: input.changedFields, previous: current, next: updated }
        });
        return updated;
      });

      return { field };
    }
  );

  app.delete(
    "/v1/record-schemas/:recordType/fields/:fieldId",
    async (request: FastifyRequest<{ Params: FieldParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      const scope = fieldScope(request.params.recordType);

      if (!hasCommunityPermission(access.subject, "cms.records.schema.manage")) {
        throw forbidden();
      }

      const current = await ensureFieldDefinition(db, scope, request.params.fieldId);
      if (current.system) {
        throw blocked("Built-in fields can't be deleted");
      }

      await db.transaction(async (tx) => {
        await deleteFieldDefinition(tx, current.id);
        await recordSchemaAudit(tx, {
          actorAccountId: context.account.id,
          fieldId: current.id,
          action: "record_schema.field_deleted",
          metadata: { recordType: scope.recordType, field: current }
        });
      });

      return { ok: true };
    }
  );

  app.post(
    "/v1/record-schemas/:recordType/fields/reorder",
    async (request: FastifyRequest<{ Params: RecordSchemaParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      const scope = fieldScope(request.params.recordType);

      if (!hasCommunityPermission(access.subject, "cms.records.schema.manage")) {
        throw forbidden();
      }

      const orderedIds = parseReorderBody(request.body);

      const fields = await db.transaction(async (tx) => {
        const reordered = await reorderFieldDefinitions(tx, scope, orderedIds);
        await recordSchemaAudit(tx, {
          actorAccountId: context.account.id,
          fieldId: orderedIds[0] ?? null,
          action: "record_schema.fields_reordered",
          metadata: { recordType: scope.recordType, order: orderedIds }
        });
        return reordered;
      });

      return { fields };
    }
  );
}

/** Build the field scope for a first-class record type (no target id). */
function fieldScope(recordType: string): FieldScope {
  if (!isFirstClassRecordType(recordType)) {
    // Owner-defined types (license_type, dataset) bind via targetId and are
    // managed through their own routes; only first-class singletons live here.
    throw notFound("Record type was not found");
  }
  return { recordType, targetId: null };
}

async function recordSchemaAudit(
  tx: Pick<typeof db, "insert">,
  input: {
    actorAccountId: string;
    fieldId: string | null;
    action: AuditActionType;
    metadata?: Record<string, unknown>;
  }
) {
  await tx.insert(schema.auditLogs).values({
    actorAccountId: input.actorAccountId,
    area: "record_schema",
    action: input.action,
    objectType: "record_field_definition",
    objectId: input.fieldId,
    metadata: input.metadata ?? {}
  });
}


