import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';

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

export const supabaseStorageKey = (() => {
  if (!isSupabaseConfigured) return null;
  try {
    return `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`;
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
        ...(supabaseStorageKey ? { storageKey: supabaseStorageKey } : {}),
      },
    });
  }
  return client;
}

/**
 * Safely inspects Supabase's own persisted auth record in localStorage to recover
 * non-secret user identity metadata when offline and token refresh cannot reach the
 * network. Never copies, returns, or stores access_token or refresh_token values.
 */
export function readPersistedSupabaseUser(): User | null {
  if (!supabaseStorageKey || typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(supabaseStorageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      refresh_token?: unknown;
      user?: Partial<User> | null;
    } | null;
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof parsed.refresh_token !== 'string' || !parsed.refresh_token.trim()) {
      return null;
    }
    const rawUser = parsed.user;
    if (!rawUser || typeof rawUser.id !== 'string' || !rawUser.id.trim()) {
      return null;
    }
    return {
      id: rawUser.id,
      email: typeof rawUser.email === 'string' ? rawUser.email : undefined,
      app_metadata:
        rawUser.app_metadata && typeof rawUser.app_metadata === 'object'
          ? rawUser.app_metadata
          : {},
      user_metadata:
        rawUser.user_metadata && typeof rawUser.user_metadata === 'object'
          ? rawUser.user_metadata
          : {},
      aud: typeof rawUser.aud === 'string' ? rawUser.aud : 'authenticated',
      created_at: typeof rawUser.created_at === 'string' ? rawUser.created_at : '',
    } as User;
  } catch {
    return null;
  }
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
