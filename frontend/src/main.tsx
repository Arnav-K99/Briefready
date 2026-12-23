import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from './features/auth/AuthProvider';
import { RouterProvider } from 'react-router-dom';
import '@fontsource-variable/dm-sans/wght.css';
import '@fontsource-variable/lora/wght.css';
import { warmProjectService } from './api/projects';
import { router } from './app/router';
import './styles/index.css';
import './styles/workspace-motion.css';

warmProjectService();

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider><RouterProvider router={router} /></AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
);
