import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { FirstClassRecordType } from "@openten8/types";

import { api, type CreateFieldInput, type FieldDefinition, type UpdateFieldInput } from "./api";
import { invalidateCommunity } from "./query-keys";

/**
 * A field schema lives on a first-class record type, a dataset, or an
 * owner-defined license type. The same field-definition engine backs all three,
 * so these hooks branch on the scope and let one `FieldsEditor` /
 * `FieldFormDialog` drive any surface.
 */
export type FieldScopeRef =
  | { kind: "record"; recordType: FirstClassRecordType }
  | { kind: "dataset"; datasetRef: string }
  | { kind: "licenseType"; typeRef: string }
  | { kind: "applicationForm"; formRef: string };

export function useCreateField(scope: FieldScopeRef) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateFieldInput) => {
      switch (scope.kind) {
        case "record":
          return api.createRecordField(scope.recordType, input);
        case "dataset":
          return api.createDatasetField(scope.datasetRef, input);
        case "licenseType":
          return api.createLicenseTypeField(scope.typeRef, input);
        case "applicationForm":
          return api.createApplicationField(scope.formRef, input);
      }
    },
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}

export function useUpdateField(scope: FieldScopeRef) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ fieldId, input }: { fieldId: string; input: UpdateFieldInput }) => {
      switch (scope.kind) {
        case "record":
          return api.updateRecordField(scope.recordType, fieldId, input);
        case "dataset":
          return api.updateDatasetField(scope.datasetRef, fieldId, input);
        case "licenseType":
          return api.updateLicenseTypeField(scope.typeRef, fieldId, input);
        case "applicationForm":
          return api.updateApplicationField(scope.formRef, fieldId, input);
      }
    },
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}

export function useDeleteField(scope: FieldScopeRef) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (fieldId: string) => {
      switch (scope.kind) {
        case "record":
          return api.deleteRecordField(scope.recordType, fieldId);
        case "dataset":
          return api.deleteDatasetField(scope.datasetRef, fieldId);
        case "licenseType":
          return api.deleteLicenseTypeField(scope.typeRef, fieldId);
        case "applicationForm":
          return api.deleteApplicationField(scope.formRef, fieldId);
      }
    },
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}

export function useReorderFields(scope: FieldScopeRef) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (order: string[]) => {
      switch (scope.kind) {
        case "record":
          return api.reorderRecordFields(scope.recordType, order);
        case "dataset":
          return api.reorderDatasetFields(scope.datasetRef, order);
        case "licenseType":
          return api.reorderLicenseTypeFields(scope.typeRef, order);
        case "applicationForm":
          return api.reorderApplicationFields(scope.formRef, order);
      }
    },
    /*
      Optimistic, like the rank ladder: a field list is reordered click by click,
      and disabling every arrow between round trips made that unusable. Every
      field list in the community sits under the community scope, so rewrite the
      positions wherever these ids are cached and roll back on failure.
    */
    onMutate: async (order: string[]) => {
      await queryClient.cancelQueries({ queryKey: ["community"] });
      const positions = new Map(order.map((id, index) => [id, index]));
      const previous = queryClient.getQueriesData({ queryKey: ["community"] });
      const touched: [readonly unknown[], unknown][] = [];

      for (const [key, data] of previous) {
        if (!isFieldList(data) || !data.some((field) => positions.has(field.id))) continue;
        touched.push([key, data]);
        queryClient.setQueryData(
          key,
          data.map((field) =>
            positions.has(field.id)
              ? { ...field, position: positions.get(field.id) as number }
              : field
          )
        );
      }
      return { previous: touched };
    },
    onError: (_error, _order, context) => {
      for (const [key, data] of context?.previous ?? []) {
        queryClient.setQueryData(key, data);
      }
    },
    onSettled: () => {
      invalidateCommunity(queryClient);
    }
  });
}

/** A cached value that is a list of field definitions (rather than a detail payload). */
function isFieldList(data: unknown): data is FieldDefinition[] {
  return (
    Array.isArray(data) &&
    data.every(
      (item) => typeof item === "object" && item !== null && "id" in item && "position" in item
    )
  );
}
