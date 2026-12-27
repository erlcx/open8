import { createQueryClient } from "@openten8/app-shell";

/**
 * The app's shared React Query client. Radio needs a module-level singleton
 * because the channel-tree confirm builders invalidate queries outside of any
 * component (see `channel-tree.tsx`), so it can't rely on `useQueryClient`.
 */
export const queryClient = createQueryClient();
