import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim().replace(/\/$/, '') ?? '';
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? '';

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    supabaseUrl.startsWith('http') &&
    !supabaseUrl.includes('YOUR_')
);

export const supabaseHost = (() => {
  if (!isSupabaseConfigured) return null;
  try {
    return new URL(supabaseUrl).host;
  } catch {
    return null;
  }
})();

let client: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured) return null;
  if (!client) {
    client = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return client;
}

export interface SupabaseConnectivityStatus {
  configured: boolean;
  host: string | null;
  reachable: boolean;
  schemaReady: boolean;
  authenticated: boolean;
  userId: string | null;
  email: string | null;
  error?: string;
}

export async function verifySupabaseReachable(): Promise<SupabaseConnectivityStatus> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    return {
      configured: false,
      host: null,
      reachable: false,
      schemaReady: false,
      authenticated: false,
      userId: null,
      email: null,
      error: 'Supabase credentials are not configured.',
    };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);

    // Check Auth health/settings (works with both legacy anon JWT and sb_publishable_ keys)
    const authResponse = await fetch(`${supabaseUrl}/auth/v1/settings`, {
      method: 'GET',
      headers: {
        apikey: supabaseAnonKey,
      },
      signal: controller.signal,
    });

    if (!authResponse.ok) {
      clearTimeout(timer);
      return {
        configured: true,
        host: supabaseHost,
        reachable: false,
        schemaReady: false,
        authenticated: false,
        userId: null,
        email: null,
        error: `Supabase Auth returned HTTP ${authResponse.status}.`,
      };
    }

    // Check if the PesaPilot schema has been applied in Postgres
    const schemaResponse = await fetch(`${supabaseUrl}/rest/v1/businesses?select=id&limit=1`, {
      method: 'GET',
      headers: {
        apikey: supabaseAnonKey,
      },
      signal: controller.signal,
    });
    clearTimeout(timer);

    let schemaReady = true;
    if (schemaResponse.status === 404) {
      const text = await schemaResponse.text();
      if (text.includes('PGRST205') || text.includes('schema cache')) {
        schemaReady = false;
      }
    }

    const { data, error } = await supabase.auth.getSession();
    if (error) {
      return {
        configured: true,
        host: supabaseHost,
        reachable: true,
        schemaReady,
        authenticated: false,
        userId: null,
        email: null,
        error: error.message,
      };
    }

    const sessionUser = data.session?.user ?? null;
    return {
      configured: true,
      host: supabaseHost,
      reachable: true,
      schemaReady,
      authenticated: Boolean(sessionUser),
      userId: sessionUser?.id ?? null,
      email: sessionUser?.email ?? null,
      error: schemaReady
        ? undefined
        : 'Database tables not found yet. Run supabase/migrations/001_pesapilot_schema.sql in Supabase SQL Editor.',
    };
  } catch (err) {
    return {
      configured: true,
      host: supabaseHost,
      reachable: false,
      schemaReady: false,
      authenticated: false,
      userId: null,
      email: null,
      error: err instanceof Error ? err.message : 'Network unreachable.',
    };
  }
}
