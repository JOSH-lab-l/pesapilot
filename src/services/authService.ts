import type { User } from '@supabase/supabase-js';
import { db } from '../db/database';
import { getSupabaseClient } from '../lib/supabase';
import { pullFromSupabase } from './syncEngine';
import type { CurrencyCode, UserProfile } from '../types/models';

export type AuthMode = 'signin' | 'signup' | 'forgot' | 'reset';

export interface PasswordValidationResult {
  valid: boolean;
  minLength: boolean;
  hasUpper: boolean;
  hasLower: boolean;
  hasNumber: boolean;
  message: string | null;
}

export interface WorkspaceResolutionResult {
  businessId: string;
  businessName: string;
  role: UserProfile['role'];
  isPlatformAdmin: boolean;
  createdNewBusiness: boolean;
}

export function validateEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}

export function validatePasswordStrength(password: string): PasswordValidationResult {
  const minLength = password.length >= 8;
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasNumber = /\d/.test(password);
  const valid = minLength && hasUpper && hasLower && hasNumber;

  let message: string | null = null;
  if (!valid) {
    message =
      'Password must be at least 8 characters and include uppercase, lowercase, and a number.';
  }
  return { valid, minLength, hasUpper, hasLower, hasNumber, message };
}

/**
 * Trusted platform administrator detection.
 * Strictly reads Supabase's server-controlled app_metadata (never user_metadata).
 */
export function isTrustedPlatformAdmin(user: User | null | undefined): boolean {
  if (!user) return false;
  const appMeta = user.app_metadata ?? {};
  const role = typeof appMeta.role === 'string' ? appMeta.role.toLowerCase() : '';
  return role === 'platform_admin' || role === 'super_admin' || appMeta.is_platform_admin === true;
}

function mapMembershipRole(role: string | null | undefined): UserProfile['role'] {
  const normalized = (role ?? '').toLowerCase();
  if (normalized === 'manager') return 'Manager';
  if (normalized === 'cashier') return 'Cashier';
  return 'Owner';
}

export function mapAuthErrorMessage(err: unknown): { message: string; isUnverifiedEmail: boolean } {
  const raw = err instanceof Error ? err.message : String(err ?? 'Authentication failed.');
  const lower = raw.toLowerCase();

  if (lower.includes('email not confirmed')) {
    return {
      message:
        'Please confirm your email address using the verification link we sent before signing in.',
      isUnverifiedEmail: true,
    };
  }
  if (lower.includes('invalid login credentials')) {
    return {
      message: 'Incorrect email address or password. Please check your details and try again.',
      isUnverifiedEmail: false,
    };
  }
  if (lower.includes('user already registered') || lower.includes('already exists')) {
    return {
      message: 'An account with this email address already exists. Please sign in instead.',
      isUnverifiedEmail: false,
    };
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return {
      message: 'Too many attempts. Please wait a few moments before trying again.',
      isUnverifiedEmail: false,
    };
  }
  if (lower.includes('password should be at least')) {
    return {
      message: 'Password does not meet the minimum security requirements (8+ characters).',
      isUnverifiedEmail: false,
    };
  }
  if (lower.includes('network') || lower.includes('failed to fetch')) {
    return {
      message: 'Unable to reach the authentication service. Check your internet connection.',
      isUnverifiedEmail: false,
    };
  }
  if (lower.includes('invalid') && lower.includes('email')) {
    return {
      message: 'Please enter a valid email address.',
      isUnverifiedEmail: false,
    };
  }

  return { message: raw, isUnverifiedEmail: false };
}

export function getDeterministicOwnerBusinessId(userId: string): string {
  return `biz_${userId.replace(/-/g, '').slice(0, 20)}`;
}

export async function registerBusinessOwner(params: {
  fullName: string;
  email: string;
  businessName: string;
  password: string;
}): Promise<{
  needsEmailConfirmation: boolean;
  email: string;
  user: User | null;
}> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error('Authentication service is not configured.');
  }

  const email = params.email.trim().toLowerCase();
  const fullName = params.fullName.trim();
  const businessName = params.businessName.trim();

  // Never pass role or admin claims into user_metadata.
  const { data, error } = await supabase.auth.signUp({
    email,
    password: params.password,
    options: {
      emailRedirectTo: `${window.location.origin}/?auth=signin`,
      data: {
        full_name: fullName,
        business_name: businessName,
      },
    },
  });

  if (error) throw error;

  // When email enumeration protection is active, Supabase returns a user with empty identities.
  if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
    throw new Error('An account with this email address already exists. Please sign in instead.');
  }

  return {
    needsEmailConfirmation: !data.session,
    email: data.user?.email ?? email,
    user: data.user ?? null,
  };
}

export async function signInWithEmail(email: string, password: string): Promise<User> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error('Authentication service is not configured.');
  }

  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });

  if (error) throw error;
  if (!data.user || !data.session) {
    throw new Error('Unable to start a session. Please try signing in again.');
  }
  return data.user;
}

export async function resendVerificationEmail(email: string): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error('Authentication service is not configured.');
  }

  const { error } = await supabase.auth.resend({
    type: 'signup',
    email: email.trim().toLowerCase(),
    options: {
      emailRedirectTo: `${window.location.origin}/?auth=signin`,
    },
  });
  if (error) throw error;
}

export async function requestPasswordReset(email: string): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error('Authentication service is not configured.');
  }

  const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
    redirectTo: `${window.location.origin}/?auth=reset-password`,
  });
  if (error) throw error;
}

export async function updateAccountPassword(newPassword: string): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error('Authentication service is not configured.');
  }

  const { error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) throw error;
}

export async function signOutUser(): Promise<void> {
  const supabase = getSupabaseClient();
  if (supabase) {
    await supabase.auth.signOut();
  }
  await db.settings.update('app_settings', {
    cloudUserId: null,
    cloudEmail: null,
  });
}

/**
 * Ensures the authenticated user's profile and business workspace exist in Supabase
 * without creating duplicate businesses on retries, and maps their authoritative
 * membership role into local app settings.
 */
export async function resolveAndSyncUserWorkspace(user: User): Promise<WorkspaceResolutionResult> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error('Authentication service is not configured.');
  }

  const isPlatformAdmin = isTrustedPlatformAdmin(user);
  const settings = await db.settings.get('app_settings');
  const metaFullName =
    typeof user.user_metadata?.full_name === 'string' ? user.user_metadata.full_name.trim() : '';
  const metaBusinessName =
    typeof user.user_metadata?.business_name === 'string'
      ? user.user_metadata.business_name.trim()
      : '';

  const resolvedName = metaFullName || settings?.userProfile.name || 'Business Owner';

  // 1. Ensure public.users profile exists (never write privileged role columns here)
  const { error: userErr } = await supabase.from('users').upsert(
    {
      id: user.id,
      email: user.email ?? '',
      full_name: resolvedName,
      phone: settings?.userProfile.phone ?? '',
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'id' }
  );
  if (userErr) {
    throw new Error(`Unable to sync user profile: ${userErr.message}`);
  }

  // 2. Check existing active memberships for this user (RLS-scoped to auth.uid())
  const { data: memberships, error: memErr } = await supabase
    .from('business_memberships')
    .select('business_id, role, is_active')
    .eq('user_id', user.id)
    .eq('is_active', true);

  if (memErr) {
    throw new Error(`Unable to verify business memberships: ${memErr.message}`);
  }

  let targetBusinessId: string;
  let membershipRole: UserProfile['role'];
  let createdNewBusiness = false;

  if (memberships && memberships.length > 0) {
    // Prefer currently active local business if the user is already a member of it
    const preferred =
      memberships.find((m) => m.business_id === settings?.activeBusinessId) ?? memberships[0];
    targetBusinessId = preferred.business_id;
    membershipRole = mapMembershipRole(preferred.role);
  } else {
    // Also check if user already owns a business (guards against retry race before trigger lookup)
    const { data: ownedBiz, error: ownedErr } = await supabase
      .from('businesses')
      .select('id, name')
      .eq('owner_id', user.id)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();

    if (ownedErr) {
      throw new Error(`Unable to check existing business workspace: ${ownedErr.message}`);
    }

    if (ownedBiz) {
      targetBusinessId = ownedBiz.id;
      membershipRole = 'Owner';
    } else {
      // Create exactly one deterministic business workspace for this new owner.
      // The Postgres trigger `trg_business_owner_membership` enrolls them as 'owner'.
      const deterministicId = getDeterministicOwnerBusinessId(user.id);
      const localBiz = settings?.activeBusinessId
        ? await db.businesses.get(settings.activeBusinessId)
        : undefined;
      const now = new Date().toISOString();
      const newBizName = metaBusinessName || localBiz?.name || 'My Business';

      const { error: createErr } = await supabase.from('businesses').insert({
        id: deterministicId,
        owner_id: user.id,
        name: newBizName,
        tagline: localBiz?.tagline ?? 'Your Business. Under Control.',
        category: localBiz?.category ?? 'Retail & General Trade',
        address: localBiz?.address ?? '',
        phone: localBiz?.phone ?? '',
        email: user.email ?? localBiz?.email ?? '',
        tax_id: localBiz?.taxId ?? '',
        currency: localBiz?.currency ?? 'UGX',
        default_low_stock_threshold: localBiz?.defaultLowStockThreshold ?? 5,
        updated_at: now,
      });

      if (createErr) {
        // Handle unique conflict on retry cleanly by checking if row already exists
        if (createErr.code !== '23505') {
          throw new Error(`Unable to create business workspace: ${createErr.message}`);
        }
      } else {
        createdNewBusiness = true;
      }

      targetBusinessId = deterministicId;
      membershipRole = 'Owner';
    }
  }

  // 3. Fetch authoritative business row from Supabase
  const { data: cloudBiz, error: bizFetchErr } = await supabase
    .from('businesses')
    .select('*')
    .eq('id', targetBusinessId)
    .maybeSingle();

  if (bizFetchErr) {
    throw new Error(`Unable to load business workspace: ${bizFetchErr.message}`);
  }

  const businessName = cloudBiz?.name ?? metaBusinessName ?? 'My Business';

  if (cloudBiz) {
    const previousLocalBizId = settings?.activeBusinessId;
    await db.businesses.put({
      id: cloudBiz.id,
      name: cloudBiz.name,
      tagline: cloudBiz.tagline ?? 'Your Business. Under Control.',
      category: cloudBiz.category ?? 'Retail',
      address: cloudBiz.address ?? '',
      phone: cloudBiz.phone ?? '',
      email: cloudBiz.email ?? '',
      taxId: cloudBiz.tax_id ?? '',
      currency: (cloudBiz.currency as CurrencyCode) ?? 'UGX',
      defaultLowStockThreshold: Number(cloudBiz.default_low_stock_threshold ?? 5),
      createdAt: cloudBiz.created_at,
      updatedAt: cloudBiz.updated_at,
      syncStatus: 'synced',
    });

    // If this was a fresh user with unsynced local starter data under a temporary local ID,
    // keep those local records intact by not deleting them from IndexedDB.
    if (previousLocalBizId && previousLocalBizId !== cloudBiz.id && createdNewBusiness) {
      const localProducts = await db.products.where('businessId').equals(previousLocalBizId).count();
      const localSales = await db.sales.where('businessId').equals(previousLocalBizId).count();
      const localExpenses = await db.expenses.where('businessId').equals(previousLocalBizId).count();
      if (localProducts === 0 && localSales === 0 && localExpenses === 0) {
        await db.categories.where('businessId').equals(previousLocalBizId).modify({
          businessId: cloudBiz.id,
        });
      }
    }
  }

  // 4. Update local settings with verified session & membership role
  if (settings) {
    await db.settings.put({
      ...settings,
      activeBusinessId: targetBusinessId,
      cloudUserId: user.id,
      cloudEmail: user.email ?? null,
      userProfile: {
        ...settings.userProfile,
        name: resolvedName,
        email: user.email ?? settings.userProfile.email,
        role: membershipRole,
      },
    });
  }

  // 5. Pull authorized cloud records for existing businesses (best-effort)
  if (!createdNewBusiness) {
    try {
      await pullFromSupabase(targetBusinessId);
    } catch {
      // Keep local workspace usable even if initial pull fails
    }
  }

  return {
    businessId: targetBusinessId,
    businessName,
    role: membershipRole,
    isPlatformAdmin,
    createdNewBusiness,
  };
}
