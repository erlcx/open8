import { DepartmentPlate, type DepartmentIdentity } from "@open8/ui";

/** Stands for the ranks that belong to no department. */
export const COMMUNITY_SCOPE = "__community__";

export function departmentOption(department: DepartmentIdentity & { id: string }) {
  return {
    value: department.id,
    label: department.name,
    icon: <DepartmentPlate department={department} />
  };
}
