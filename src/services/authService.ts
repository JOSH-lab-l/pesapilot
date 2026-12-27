import type { User } from '@supabase/supabase-js';
import { db } from '../db/database';
import { getSupabaseClient } from '../lib/supabase';
import { pullFromSupabase } from './syncEngine';
import type { CurrencyCode, ScopedUserProfile, UserProfile } from '../types/models';

export type AuthMode = 'signin' | 'signup' | 'forgot' | 'reset';

export const DEFAULT_GUEST_PROFILE: UserProfile = {
  name: 'Business Owner',
  email: '',
  phone: '',
  role: 'Owner',
};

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
  userProfile: ScopedUserProfile;
  stale?: boolean;
}

function deriveFallbackNameFromEmail(email: string | null | undefined): string {
  if (!email) return 'Business Owner';
  const local = email.split('@')[0]?.trim() ?? '';
  if (!local) return 'Business Owner';
  const words = local
    .split(/[._-]+/)
    .map((w) => w.replace(/\d+$/g, '').trim())
    .filter(Boolean);
  if (words.length === 0) return 'Business Owner';
  return words
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

function readMetadataFullName(user: User): string {
  const fullName =
    typeof user.user_metadata?.full_name === 'string'
      ? user.user_metadata.full_name.trim()
      : '';
  if (fullName) return fullName;
  const altName =
    typeof user.user_metadata?.name === 'string' ? user.user_metadata.name.trim() : '';
  return altName;
}

/**
 * Derives an immediate, safe in-memory profile strictly from the authenticated
 * Supabase user and that specific user's cached profile (never another user's).
 */
export function deriveProfileFromAuthUser(
  user: User,
  cachedForUser?: ScopedUserProfile | null
): UserProfile {
  const validCached = cachedForUser && cachedForUser.userId === user.id ? cachedForUser : null;
  const metaName = readMetadataFullName(user);
  const name =
    validCached?.name?.trim() ||
    metaName ||
    deriveFallbackNameFromEmail(user.email);

  return {
    name,
    email: user.email ?? validCached?.email ?? '',
    phone: validCached?.phone ?? '',
    role: validCached?.role ?? 'Owner',
  };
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

export type AuthErrorKind = 'network' | 'discarded' | 'expired_or_invalid';

/**
 * Classifies Supabase auth/workspace errors so temporary network unavailability
 * is never mistaken for an expired session or genuine sign-out.
 */
export function classifyAuthError(err: unknown): AuthErrorKind {
  if (!err) return 'expired_or_invalid';
  const obj = typeof err === 'object' ? (err as Record<string, unknown>) : null;
  const name = typeof obj?.name === 'string' ? obj.name : '';
  const code = typeof obj?.code === 'string' ? obj.code.toLowerCase() : '';
  const status = typeof obj?.status === 'number' ? obj.status : null;
  const rawMessage =
    err instanceof Error
      ? err.message
      : typeof obj?.message === 'string'
        ? obj.message
        : String(err);
  const lower = rawMessage.toLowerCase();

  if (name === 'AuthRefreshDiscardedError') {
    return 'discarded';
  }

  if (
    name === 'AuthRetryableFetchError' ||
    status === 0 ||
    status === 429 ||
    (status !== null && status >= 500) ||
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed') ||
    lower.includes('network') ||
    lower.includes('load failed') ||
    lower.includes('fetch failed') ||
    lower.includes('timed out') ||
    lower.includes('timeout') ||
    lower.includes('aborted') ||
    lower.includes('offline') ||
    lower.includes('err_internet_disconnected') ||
    lower.includes('err_name_not_resolved') ||
    lower.includes('connection refused') ||
    lower.includes('econn')
  ) {
    return 'network';
  }

  if (
    name === 'AuthSessionMissingError' ||
    code === 'refresh_token_not_found' ||
    code === 'refresh_token_already_used' ||
    code === 'session_not_found' ||
    code === 'session_expired' ||
    code === 'invalid_grant' ||
    code === 'bad_jwt' ||
    code === 'user_not_found' ||
    code === 'user_banned' ||
    lower.includes('invalid refresh token') ||
    lower.includes('refresh token not found') ||
    lower.includes('refresh token has already been used') ||
    lower.includes('session not found') ||
    lower.includes('session expired') ||
    lower.includes('jwt expired') ||
    lower.includes('invalid grant') ||
    lower.includes('auth session missing') ||
    status === 400 ||
    status === 401 ||
    status === 403
  ) {
    return 'expired_or_invalid';
  }

  // If the browser explicitly reports offline and error isn't a known auth rejection,
  // treat it conservatively as a network outage rather than logging the user out.
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'network';
  }

  return 'expired_or_invalid';
}

export function isNetworkError(err: unknown): boolean {
  return classifyAuthError(err) === 'network';
}

/**
 * Clears active user-specific identity from settings without deleting legitimate
 * business records, notifications, or pending offline sync operations.
 */
export async function clearLocalSessionIdentity(): Promise<void> {
  const existing = await db.settings.get('app_settings');
  if (!existing) return;
  await db.settings.put({
    ...existing,
    cloudUserId: null,
    cloudEmail: null,
    userProfile: { ...DEFAULT_GUEST_PROFILE },
  });
}

export async function updateOwnCloudProfile(
  authUserId: string,
  profile: { fullName: string; phone: string }
): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) return;
  const { data } = await supabase.auth.getSession();
  if (data.session?.user?.id !== authUserId) return;

  await supabase
    .from('users')
    .update({
      full_name: profile.fullName.trim(),
      phone: profile.phone.trim(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', authUserId);
}

export async function signOutUser(): Promise<void> {
  const supabase = getSupabaseClient();
  try {
    if (supabase) {
      const { error } = await supabase.auth.signOut();
      // Default global signOut fails offline and retains localStorage; fall back
      // to local scope so an explicit user sign-out actually ends this session.
      if (error && isNetworkError(error)) {
        await supabase.auth.signOut({ scope: 'local' });
      }
    }
  } catch {
    if (supabase) {
      await supabase.auth.signOut({ scope: 'local' }).catch(() => {
        // Always finish clearing local identity below
      });
    }
  } finally {
    await clearLocalSessionIdentity();
  }
}

/**
 * Ensures the authenticated user's profile and business workspace exist in Supabase
 * without leaking or reusing any previous user's cached profile or role.
 * Supports `shouldCommit` to safely discard results when accounts switch rapidly.
 */
export async function resolveAndSyncUserWorkspace(
  user: User,
  options?: { shouldCommit?: () => boolean }
): Promise<WorkspaceResolutionResult> {
  const shouldCommit = options?.shouldCommit ?? (() => true);
  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error('Authentication service is not configured.');
  }

  const isPlatformAdmin = isTrustedPlatformAdmin(user);
  const settings = await db.settings.get('app_settings');
  const cachedForThisUser =
    settings?.userProfilesById?.[user.id]?.userId === user.id
      ? settings.userProfilesById[user.id]
      : null;

  const metaFullName = readMetadataFullName(user);
  const metaBusinessName =
    typeof user.user_metadata?.business_name === 'string'
      ? user.user_metadata.business_name.trim()
      : '';

  // 1. Fetch this authenticated user's own authoritative profile row from public.users
  // (RLS-scoped strictly to auth.uid()). Never read or fall back to unscoped settings.userProfile.
  const { data: existingCloudProfile, error: profileFetchErr } = await supabase
    .from('users')
    .select('id, email, full_name, phone')
    .eq('id', user.id)
    .maybeSingle();

  if (profileFetchErr) {
    throw new Error(`Unable to load user profile: ${profileFetchErr.message}`);
  }

  if (!shouldCommit()) {
    const staleProfile: ScopedUserProfile = {
      userId: user.id,
      ...deriveProfileFromAuthUser(user, cachedForThisUser),
      businessId: cachedForThisUser?.businessId ?? null,
      updatedAt: new Date().toISOString(),
    };
    return {
      businessId: cachedForThisUser?.businessId ?? '',
      businessName: '',
      role: staleProfile.role,
      isPlatformAdmin,
      createdNewBusiness: false,
      userProfile: staleProfile,
      stale: true,
    };
  }

  const resolvedName =
    (typeof existingCloudProfile?.full_name === 'string'
      ? existingCloudProfile.full_name.trim()
      : '') ||
    metaFullName ||
    cachedForThisUser?.name?.trim() ||
    deriveFallbackNameFromEmail(user.email);

  const resolvedPhone =
    (typeof existingCloudProfile?.phone === 'string' ? existingCloudProfile.phone : '') ||
    cachedForThisUser?.phone ||
    '';

  const resolvedEmail = user.email ?? existingCloudProfile?.email ?? cachedForThisUser?.email ?? '';

  // Ensure public.users row exists/matches this user ONLY (never writes role/admin columns
  // and never overwrites with another user's cached name or phone).
  if (
    !existingCloudProfile ||
    !existingCloudProfile.full_name?.trim() ||
    existingCloudProfile.email !== resolvedEmail
  ) {
    const { error: userErr } = await supabase.from('users').upsert(
      {
        id: user.id,
        email: resolvedEmail,
        full_name: resolvedName,
        phone: resolvedPhone,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    );
    if (userErr) {
      throw new Error(`Unable to sync user profile: ${userErr.message}`);
    }
  }

  if (!shouldCommit()) {
    const staleProfile: ScopedUserProfile = {
      userId: user.id,
      name: resolvedName,
      email: resolvedEmail,
      phone: resolvedPhone,
      role: cachedForThisUser?.role ?? 'Owner',
      businessId: cachedForThisUser?.businessId ?? null,
      updatedAt: new Date().toISOString(),
    };
    return {
      businessId: cachedForThisUser?.businessId ?? '',
      businessName: '',
      role: staleProfile.role,
      isPlatformAdmin,
      createdNewBusiness: false,
      userProfile: staleProfile,
      stale: true,
    };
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
    // Only prefer a previous business ID if it belonged to THIS authenticated user.
    const sameUserPreferredBizId =
      settings?.cloudUserId === user.id
        ? settings.activeBusinessId
        : cachedForThisUser?.businessId ?? null;
    const preferred =
      (sameUserPreferredBizId
        ? memberships.find((m) => m.business_id === sameUserPreferredBizId)
        : undefined) ?? memberships[0];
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
      const localBiz =
        settings?.activeBusinessId && settings?.cloudUserId === user.id
          ? await db.businesses.get(settings.activeBusinessId)
          : undefined;
      const now = new Date().toISOString();
      const newBizName = metaBusinessName || localBiz?.name || 'My Business';

      if (!shouldCommit()) {
        const staleProfile: ScopedUserProfile = {
          userId: user.id,
          name: resolvedName,
          email: resolvedEmail,
          phone: resolvedPhone,
          role: 'Owner',
          businessId: deterministicId,
          updatedAt: now,
        };
        return {
          businessId: deterministicId,
          businessName: newBizName,
          role: 'Owner',
          isPlatformAdmin,
          createdNewBusiness: false,
          userProfile: staleProfile,
          stale: true,
        };
      }

      const { error: createErr } = await supabase.from('businesses').insert({
        id: deterministicId,
        owner_id: user.id,
        name: newBizName,
        tagline: localBiz?.tagline ?? 'Your Business. Under Control.',
        category: localBiz?.category ?? 'Retail & General Trade',
        address: localBiz?.address ?? '',
        phone: localBiz?.phone ?? '',
        email: resolvedEmail || localBiz?.email || '',
        tax_id: localBiz?.taxId ?? '',
        currency: localBiz?.currency ?? 'UGX',
        default_low_stock_threshold: localBiz?.defaultLowStockThreshold ?? 5,
        updated_at: now,
      });

      if (createErr) {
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
  const nowIso = new Date().toISOString();
  const scopedProfile: ScopedUserProfile = {
    userId: user.id,
    name: resolvedName,
    email: resolvedEmail,
    phone: resolvedPhone,
    role: membershipRole,
    businessId: targetBusinessId,
    updatedAt: nowIso,
  };

  if (!shouldCommit()) {
    return {
      businessId: targetBusinessId,
      businessName,
      role: membershipRole,
      isPlatformAdmin,
      createdNewBusiness,
      userProfile: scopedProfile,
      stale: true,
    };
  }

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

    // Keep any existing local records intact — only move default empty categories.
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

  // 4. Re-read latest settings right before committing to preserve concurrent preferences
  const latestSettings = await db.settings.get('app_settings');
  if (latestSettings && shouldCommit()) {
    await db.settings.put({
      ...latestSettings,
      activeBusinessId: targetBusinessId,
      cloudUserId: user.id,
      cloudEmail: user.email ?? null,
      userProfile: {
        name: scopedProfile.name,
        email: scopedProfile.email,
        phone: scopedProfile.phone,
        role: scopedProfile.role,
      },
      userProfilesById: {
        ...(latestSettings.userProfilesById ?? {}),
        [user.id]: scopedProfile,
      },
    });
  }

  // 5. Pull authorized cloud records for existing businesses (best-effort)
  if (!createdNewBusiness && shouldCommit()) {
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
    userProfile: scopedProfile,
  };
}
