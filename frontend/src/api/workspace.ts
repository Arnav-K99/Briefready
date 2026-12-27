import type { User } from 'firebase/auth';

export type WorkspaceUser = Pick<User, 'uid' | 'getIdToken'>;
export const sharedWorkspace = import.meta.env.VITE_SHARED_WORKSPACE === 'true';
export const clientLinksEnabled = sharedWorkspace || import.meta.env.VITE_CLIENT_LINKS_ENABLED === 'true';
export const localWorkspaceUser: WorkspaceUser = {
  uid: 'local-shared-workspace',
  getIdToken: async () => '',
};
