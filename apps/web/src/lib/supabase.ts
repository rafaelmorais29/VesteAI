import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let browserClient: SupabaseClient | null = null;

/**
 * Supabase is used for object storage (garment photos, avatar assets) only.
 * Auth is handled by the FastAPI backend with custom JWTs.
 *
 * Returns `null` when the Supabase environment variables are not configured,
 * so storage-dependent features can degrade gracefully instead of crashing the
 * whole application at import time.
 */
export function getSupabaseClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) return null;
  if (!browserClient) browserClient = createClient(url, anonKey);
  return browserClient;
}
