'use client';

import { ReactNode } from 'react';

/**
 * Authentication in VesteAI is handled by the FastAPI backend (JWT access +
 * refresh tokens stored in localStorage). Supabase is only used for object
 * storage, so no session provider is required at the React tree root.
 */
export function Providers({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
