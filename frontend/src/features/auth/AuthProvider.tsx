import { createContext, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { onAuthStateChanged } from 'firebase/auth';
import type { User } from 'firebase/auth';
import { useDraft } from '../intake/draft';
import { firebaseAuth } from './firebase';

const AuthContext = createContext<{ user: User | null; ready: boolean }>({ user: null, ready: false });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [auth, setAuth] = useState({ user: null as User | null, ready: !firebaseAuth });
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!firebaseAuth) return;
    let previousUid: string | undefined;
    return onAuthStateChanged(firebaseAuth, (user) => {
      if (previousUid && user?.uid !== previousUid) {
        queryClient.removeQueries({ queryKey: ['projects'] });
        useDraft.getState().clear();
      }
      previousUid = user?.uid;
      setAuth({ user, ready: true });
    });
  }, [queryClient]);

  return <AuthContext.Provider value={auth}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
