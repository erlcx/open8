import { useQuery } from "@tanstack/react-query";

import { api } from "./api";

export function useHome() {
  return useQuery({ queryKey: ["community", "home"], queryFn: () => api.getHome() });
}
