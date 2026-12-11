import { useQuery } from '@tanstack/react-query';
import type { User } from 'firebase/auth';
import { briefApi } from '../../api/briefs';

export const briefKey = (uid: string | undefined, projectId: string | undefined) =>
  ['projects', uid, projectId, 'brief'] as const;

export function useBrief(user: User | null, projectId: string | undefined) {
  return useQuery({
    queryKey: briefKey(user?.uid, projectId),
    queryFn: ({ signal }) => briefApi.get(user!, projectId!, signal),
    enabled: Boolean(user && projectId),
    staleTime: 10_000,
  });
}
