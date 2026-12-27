import { localWorkspaceUser, sharedWorkspace } from '../../api/workspace';
import { createContext, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { onAuthStateChanged, signInAnonymously } from 'firebase/auth';
import type { WorkspaceUser as User } from '../../api/workspace';
import { useDraft } from '../intake/draft';
import { firebaseAuth } from './firebase';

let openingWorkspace: ReturnType<typeof signInAnonymously> | undefined;

const AuthContext = createContext<{ user: User | null; ready: boolean }>({ user: null, ready: false });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [auth, setAuth] = useState({ user: (sharedWorkspace ? localWorkspaceUser : null) as User | null, ready: !firebaseAuth });
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!firebaseAuth) return;
    let previousUid: string | undefined;
    let active = true;
    const service = firebaseAuth;
    const unsubscribe = onAuthStateChanged(service, (user) => {
      if (previousUid && user?.uid !== previousUid) {
        queryClient.removeQueries({ queryKey: ['projects'] });
        useDraft.getState().clear();
      }
      previousUid = user?.uid;
      if (user) {
        setAuth({ user, ready: true });
        return;
      }
      setAuth({ user: null, ready: false });
      openingWorkspace ??= signInAnonymously(service).finally(() => { openingWorkspace = undefined; });
      void openingWorkspace.catch(() => {
        if (active) setAuth({ user: null, ready: true });
      });
    });
    return () => { active = false; unsubscribe(); };
  }, [queryClient]);

  return <AuthContext.Provider value={auth}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
