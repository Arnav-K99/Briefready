import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

// An action link can ask the destination to generate its artifact once.
export function useGenerationIntent(kind: 'srs' | 'dependencies', loaded: boolean, exists: boolean, generate: () => void) {
  const location = useLocation();
  const navigate = useNavigate();
  const handled = useRef<string | null>(null);
  const request = location.state?.generate;

  useEffect(() => {
    if (request !== kind || !loaded || handled.current === location.key) return;
    handled.current = location.key;
    void navigate({ pathname: location.pathname, search: location.search, hash: location.hash }, { replace: true, state: null });
    if (!exists) generate();
  }, [exists, generate, kind, loaded, location, navigate, request]);
}
