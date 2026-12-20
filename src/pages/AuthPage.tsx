import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Mail,
  ShieldCheck,
  Store,
  WifiOff,
} from 'lucide-react';
import {
  mapAuthErrorMessage,
  registerBusinessOwner,
  requestPasswordReset,
  resendVerificationEmail,
  signInWithEmail,
  updateAccountPassword,
  validateEmail,
  validatePasswordStrength,
  type AuthMode,
} from '../services/authService';
import { isSupabaseConfigured } from '../lib/supabase';

interface AuthPageProps {
  initialMode: AuthMode;
  onModeChange: (mode: AuthMode) => void;
  onAuthenticated: () => Promise<void>;
  onCancel: () => void;
}

export const AuthPage: React.FC<AuthPageProps> = ({
  initialMode,
  onModeChange,
  onAuthenticated,
  onCancel,
}) => {
  const mode = initialMode;

  // Shared / Sign-In / Sign-Up fields
  const [fullName, setFullName] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Password visibility
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Feedback & submission state
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null);
  const [verificationSentTo, setVerificationSentTo] = useState<string | null>(null);

  const passwordCheck = validatePasswordStrength(password);

  const switchMode = (nextMode: AuthMode) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setUnverifiedEmail(null);
    setVerificationSentTo(null);
    setShowPassword(false);
    setShowConfirmPassword(false);
    onModeChange(nextMode);
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    setErrorMsg(null);
    setSuccessMsg(null);
    setUnverifiedEmail(null);

    if (!email.trim() || !password) {
      setErrorMsg('Please enter both your email address and password.');
      return;
    }
    if (!validateEmail(email)) {
      setErrorMsg('Please enter a valid email address.');
      return;
    }

    setSubmitting(true);
    try {
      await signInWithEmail(email, password);
      await onAuthenticated();
    } catch (err) {
      const mapped = mapAuthErrorMessage(err);
      setErrorMsg(mapped.message);
      if (mapped.isUnverifiedEmail) {
        setUnverifiedEmail(email.trim().toLowerCase());
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    setErrorMsg(null);
    setSuccessMsg(null);
    setVerificationSentTo(null);

    if (!fullName.trim()) {
      setErrorMsg('Please enter your full name.');
      return;
    }
    if (!email.trim() || !validateEmail(email)) {
      setErrorMsg('Please enter a valid email address.');
      return;
    }
    if (!businessName.trim()) {
      setErrorMsg('Please enter your business name.');
      return;
    }
    if (!passwordCheck.valid) {
      setErrorMsg(passwordCheck.message);
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Password and confirmation password do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await registerBusinessOwner({
        fullName,
        email,
        businessName,
        password,
      });

      if (result.needsEmailConfirmation) {
        setVerificationSentTo(result.email);
        setSuccessMsg(
          `Your account for ${businessName.trim()} has been created. We sent a verification link to ${result.email}. Confirm your email, then sign in to open your business workspace.`
        );
        setPassword('');
        setConfirmPassword('');
      } else {
        setSuccessMsg('Account created successfully. Opening your business workspace...');
        await onAuthenticated();
      }
    } catch (err) {
      const mapped = mapAuthErrorMessage(err);
      setErrorMsg(mapped.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    setErrorMsg(null);
    setSuccessMsg(null);

    if (!email.trim() || !validateEmail(email)) {
      setErrorMsg('Please enter the email address associated with your account.');
      return;
    }

    setSubmitting(true);
    try {
      await requestPasswordReset(email);
      setSuccessMsg(
        `If an account exists for ${email.trim().toLowerCase()}, a password reset link has been sent. Please check your inbox and spam folder.`
      );
    } catch (err) {
      const mapped = mapAuthErrorMessage(err);
      setErrorMsg(mapped.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    setErrorMsg(null);
    setSuccessMsg(null);

    if (!passwordCheck.valid) {
      setErrorMsg(passwordCheck.message);
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('New password and confirmation do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await updateAccountPassword(password);
      setSuccessMsg('Your password has been updated. Redirecting to your workspace...');
      setPassword('');
      setConfirmPassword('');
      await onAuthenticated();
    } catch (err) {
      const mapped = mapAuthErrorMessage(err);
      setErrorMsg(mapped.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    const target = unverifiedEmail || verificationSentTo || email.trim().toLowerCase();
    if (!target || resending) return;

    setResending(true);
    setErrorMsg(null);
    try {
      await resendVerificationEmail(target);
      setSuccessMsg(`A new verification email was sent to ${target}.`);
    } catch (err) {
      const mapped = mapAuthErrorMessage(err);
      setErrorMsg(mapped.message);
    } finally {
      setResending(false);
    }
  };

  const headingByMode: Record<AuthMode, { title: string; subtitle: string }> = {
    signin: {
      title: 'Sign in to PesaPilot',
      subtitle: 'Access your business workspace, sales, inventory, and reports.',
    },
    signup: {
      title: 'Create your business account',
      subtitle: 'Set up your independent business workspace in under a minute.',
    },
    forgot: {
      title: 'Reset your password',
      subtitle: 'Enter your account email and we will send you a password reset link.',
    },
    reset: {
      title: 'Set a new password',
      subtitle: 'Choose a strong password for your PesaPilot account.',
    },
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0B1220] flex flex-col lg:flex-row">
      {/* Left Brand Panel (Desktop) */}
      <div className="hidden lg:flex lg:w-[44%] xl:w-[42%] flex-col justify-between bg-[#0F2544] dark:bg-[#09111E] dark:border-r dark:border-slate-800/80 p-10 text-white">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-600 font-display text-xl font-bold text-white">
            P
          </div>
          <div>
            <div className="font-display text-xl font-bold tracking-tight">PesaPilot</div>
            <p className="text-xs text-slate-300">Your Business. Under Control.</p>
          </div>
        </div>

        <div className="space-y-6 max-w-md">
          <h1 className="font-display text-3xl font-bold leading-tight">
            Manage sales, stock, and expenses from one reliable workspace.
          </h1>
          <p className="text-sm leading-relaxed text-slate-300">
            Built for independent retail shops, supermarkets, and growing businesses—with full
            offline support and secure cloud synchronization across devices.
          </p>

          <div className="space-y-4 pt-2 text-sm text-slate-200">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 rounded-lg bg-white/10 p-2 text-teal-300">
                <Store className="h-4 w-4" />
              </div>
              <div>
                <p className="font-semibold text-white">Private business workspace</p>
                <p className="text-xs text-slate-300">
                  Each business keeps its own products, receipts, expenses, and staff memberships.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <div className="mt-0.5 rounded-lg bg-white/10 p-2 text-teal-300">
                <WifiOff className="h-4 w-4" />
              </div>
              <div>
                <p className="font-semibold text-white">Works offline first</p>
                <p className="text-xs text-slate-300">
                  Keep selling without internet; records sync safely when connectivity returns.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <div className="mt-0.5 rounded-lg bg-white/10 p-2 text-teal-300">
                <ShieldCheck className="h-4 w-4" />
              </div>
              <div>
                <p className="font-semibold text-white">Role-based protection</p>
                <p className="text-xs text-slate-300">
                  Owners, managers, and cashiers only see data permitted by their membership.
                </p>
              </div>
            </div>
          </div>
        </div>

        <p className="text-xs text-slate-400">
          © {new Date().getFullYear()} PesaPilot Business Management
        </p>
      </div>

      {/* Right Authentication Form Area */}
      <div className="flex flex-1 flex-col justify-center px-4 py-8 sm:px-8 lg:px-12">
        <div className="mx-auto w-full max-w-md space-y-6">
          {/* Mobile Brand Header */}
          <div className="flex items-center justify-between lg:justify-end">
            <div className="flex items-center gap-2.5 lg:hidden">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#0F2544] dark:bg-teal-600 font-display text-lg font-bold text-white">
                P
              </div>
              <div>
                <div className="font-display text-base font-bold text-[#0F2544] dark:text-slate-100">PesaPilot</div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Your Business. Under Control.</p>
              </div>
            </div>

            {mode !== 'reset' && (
              <button
                type="button"
                onClick={onCancel}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-[#0F2544] dark:hover:text-slate-100"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to Workspace
              </button>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111B2E] p-6 sm:p-8 shadow-xs space-y-6">
            <div>
              <h2 className="font-display text-xl font-bold text-[#0F2544] dark:text-slate-100">
                {headingByMode[mode].title}
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                {headingByMode[mode].subtitle}
              </p>
            </div>

            {/* Mode Switch Tabs for Sign In / Create Account */}
            {(mode === 'signin' || mode === 'signup') && (
              <div className="grid grid-cols-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#0E1729] p-1 text-xs font-medium">
                <button
                  type="button"
                  onClick={() => switchMode('signin')}
                  className={`rounded-md py-2 transition-colors ${
                    mode === 'signin'
                      ? 'bg-white dark:bg-[#162238] text-[#0F2544] dark:text-slate-100 shadow-xs font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => switchMode('signup')}
                  className={`rounded-md py-2 transition-colors ${
                    mode === 'signup'
                      ? 'bg-white dark:bg-[#162238] text-[#0F2544] dark:text-slate-100 shadow-xs font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Create Account
                </button>
              </div>
            )}

            {!isSupabaseConfigured ? (
              <div className="rounded-lg border border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/35 p-4 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                Cloud authentication is currently unavailable. You can continue using PesaPilot in
                offline local mode via <strong>Back to Workspace</strong>.
              </div>
            ) : (
              <>
                {errorMsg && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 p-3.5 text-xs text-red-700 dark:text-red-300"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div className="space-y-2">
                      <p>{errorMsg}</p>
                      {unverifiedEmail && (
                        <button
                          type="button"
                          disabled={resending}
                          onClick={handleResendVerification}
                          className="font-semibold text-red-800 dark:text-red-200 underline hover:no-underline disabled:opacity-60"
                        >
                          {resending ? 'Sending verification link...' : 'Resend verification email'}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {successMsg && (
                  <div
                    role="status"
                    className="flex items-start gap-2.5 rounded-lg border border-teal-200 dark:border-teal-800/60 bg-teal-50 dark:bg-teal-950/40 p-3.5 text-xs text-teal-900 dark:text-teal-200"
                  >
                    {verificationSentTo ? (
                      <Mail className="mt-0.5 h-4 w-4 shrink-0 text-teal-700 dark:text-teal-400" />
                    ) : (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-700 dark:text-teal-400" />
                    )}
                    <div className="space-y-2">
                      <p>{successMsg}</p>
                      {verificationSentTo && (
                        <div className="flex flex-wrap items-center gap-3 pt-0.5">
                          <button
                            type="button"
                            onClick={() => switchMode('signin')}
                            className="font-semibold text-[#0F2544] dark:text-teal-200 underline hover:no-underline"
                          >
                            Go to Sign In
                          </button>
                          <button
                            type="button"
                            disabled={resending}
                            onClick={handleResendVerification}
                            className="font-medium text-teal-800 dark:text-teal-300 underline hover:no-underline disabled:opacity-60"
                          >
                            {resending ? 'Resending...' : 'Resend email'}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* SIGN IN FORM */}
                {mode === 'signin' && (
                  <form onSubmit={handleSignIn} className="space-y-4" noValidate>
                    <div>
                      <label htmlFor="signin-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Email Address
                      </label>
                      <input
                        id="signin-email"
                        type="email"
                        autoComplete="email"
                        required
                        disabled={submitting}
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@yourbusiness.com"
                        className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1220] px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-600 dark:focus:border-teal-400 focus:outline-none disabled:bg-slate-50 dark:disabled:bg-[#0E1729]"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between">
                        <label
                          htmlFor="signin-password"
                          className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                        >
                          Password
                        </label>
                        <button
                          type="button"
                          onClick={() => switchMode('forgot')}
                          className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:text-teal-800 dark:hover:text-teal-300 hover:underline"
                        >
                          Forgot password?
                        </button>
                      </div>
                      <div className="relative mt-1">
                        <input
                          id="signin-password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="current-password"
                          required
                          disabled={submitting}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Enter your password"
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1220] px-3 py-2.5 pr-10 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-600 dark:focus:border-teal-400 focus:outline-none disabled:bg-slate-50 dark:disabled:bg-[#0E1729]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                        >
                          {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={submitting}
                      className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0F2544] dark:bg-teal-600 py-2.5 text-sm font-semibold text-white hover:bg-[#16335c] dark:hover:bg-teal-500 disabled:opacity-60 transition-colors"
                    >
                      {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                      {submitting ? 'Signing in...' : 'Sign In'}
                    </button>

                    <p className="text-center text-xs text-slate-600 dark:text-slate-400">
                      New to PesaPilot?{' '}
                      <button
                        type="button"
                        onClick={() => switchMode('signup')}
                        className="font-semibold text-teal-700 dark:text-teal-400 hover:underline"
                      >
                        Create Account
                      </button>
                    </p>
                  </form>
                )}

                {/* CREATE ACCOUNT FORM */}
                {mode === 'signup' && (
                  <form onSubmit={handleSignUp} className="space-y-4" noValidate>
                    <div>
                      <label htmlFor="signup-fullname" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Full Name *
                      </label>
                      <input
                        id="signup-fullname"
                        type="text"
                        autoComplete="name"
                        required
                        disabled={submitting}
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="e.g. Sarah Nakato"
                        className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1220] px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-600 dark:focus:border-teal-400 focus:outline-none disabled:bg-slate-50 dark:disabled:bg-[#0E1729]"
                      />
                    </div>

                    <div>
                      <label htmlFor="signup-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Email Address *
                      </label>
                      <input
                        id="signup-email"
                        type="email"
                        autoComplete="email"
                        required
                        disabled={submitting}
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@yourbusiness.com"
                        className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1220] px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-600 dark:focus:border-teal-400 focus:outline-none disabled:bg-slate-50 dark:disabled:bg-[#0E1729]"
                      />
                    </div>

                    <div>
                      <label htmlFor="signup-business" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Business Name *
                      </label>
                      <input
                        id="signup-business"
                        type="text"
                        autoComplete="organization"
                        required
                        disabled={submitting}
                        value={businessName}
                        onChange={(e) => setBusinessName(e.target.value)}
                        placeholder="e.g. Nakato General Mart"
                        className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1220] px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-600 dark:focus:border-teal-400 focus:outline-none disabled:bg-slate-50 dark:disabled:bg-[#0E1729]"
                      />
                    </div>

                    <div>
                      <label htmlFor="signup-password" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Password *
                      </label>
                      <div className="relative mt-1">
                        <input
                          id="signup-password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          required
                          disabled={submitting}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Create a strong password"
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1220] px-3 py-2.5 pr-10 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-600 dark:focus:border-teal-400 focus:outline-none disabled:bg-slate-50 dark:disabled:bg-[#0E1729]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                        >
                          {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                      {password.length > 0 && (
                        <ul className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
                          <li className={passwordCheck.minLength ? 'text-teal-700 dark:text-teal-400' : 'text-slate-500 dark:text-slate-400'}>
                            {passwordCheck.minLength ? '✓' : '·'} 8+ characters
                          </li>
                          <li className={passwordCheck.hasUpper ? 'text-teal-700 dark:text-teal-400' : 'text-slate-500 dark:text-slate-400'}>
                            {passwordCheck.hasUpper ? '✓' : '·'} Uppercase letter
                          </li>
                          <li className={passwordCheck.hasLower ? 'text-teal-700 dark:text-teal-400' : 'text-slate-500 dark:text-slate-400'}>
                            {passwordCheck.hasLower ? '✓' : '·'} Lowercase letter
                          </li>
                          <li className={passwordCheck.hasNumber ? 'text-teal-700 dark:text-teal-400' : 'text-slate-500 dark:text-slate-400'}>
                            {passwordCheck.hasNumber ? '✓' : '·'} At least one number
                          </li>
                        </ul>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="signup-confirm-password"
                        className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                      >
                        Confirm Password *
                      </label>
                      <div className="relative mt-1">
                        <input
                          id="signup-confirm-password"
                          type={showConfirmPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          required
                          disabled={submitting}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="Re-enter your password"
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1220] px-3 py-2.5 pr-10 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-600 dark:focus:border-teal-400 focus:outline-none disabled:bg-slate-50 dark:disabled:bg-[#0E1729]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowConfirmPassword((prev) => !prev)}
                          aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                        >
                          {showConfirmPassword ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={submitting}
                      className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0D9488] dark:bg-teal-600 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 dark:hover:bg-teal-500 disabled:opacity-60 transition-colors"
                    >
                      {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                      {submitting ? 'Creating account...' : 'Create Account'}
                    </button>

                    <p className="text-center text-xs text-slate-600 dark:text-slate-400">
                      Already have an account?{' '}
                      <button
                        type="button"
                        onClick={() => switchMode('signin')}
                        className="font-semibold text-[#0F2544] dark:text-teal-400 hover:underline"
                      >
                        Sign In
                      </button>
                    </p>
                  </form>
                )}

                {/* FORGOT PASSWORD FORM */}
                {mode === 'forgot' && (
                  <form onSubmit={handleForgotPassword} className="space-y-4" noValidate>
                    <div>
                      <label htmlFor="forgot-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Email Address
                      </label>
                      <input
                        id="forgot-email"
                        type="email"
                        autoComplete="email"
                        required
                        disabled={submitting}
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@yourbusiness.com"
                        className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1220] px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-600 dark:focus:border-teal-400 focus:outline-none disabled:bg-slate-50 dark:disabled:bg-[#0E1729]"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={submitting}
                      className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0F2544] dark:bg-teal-600 py-2.5 text-sm font-semibold text-white hover:bg-[#16335c] dark:hover:bg-teal-500 disabled:opacity-60 transition-colors"
                    >
                      {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                      {submitting ? 'Sending reset link...' : 'Send Reset Link'}
                    </button>

                    <p className="text-center text-xs text-slate-600 dark:text-slate-400">
                      Remembered your password?{' '}
                      <button
                        type="button"
                        onClick={() => switchMode('signin')}
                        className="font-semibold text-teal-700 dark:text-teal-400 hover:underline"
                      >
                        Back to Sign In
                      </button>
                    </p>
                  </form>
                )}

                {/* SET NEW PASSWORD FORM (after recovery link) */}
                {mode === 'reset' && (
                  <form onSubmit={handleResetPassword} className="space-y-4" noValidate>
                    <div>
                      <label htmlFor="reset-password" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        New Password *
                      </label>
                      <div className="relative mt-1">
                        <input
                          id="reset-password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          required
                          disabled={submitting}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Create a new strong password"
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1220] px-3 py-2.5 pr-10 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-600 dark:focus:border-teal-400 focus:outline-none disabled:bg-slate-50 dark:disabled:bg-[#0E1729]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                        >
                          {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="reset-confirm-password"
                        className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                      >
                        Confirm New Password *
                      </label>
                      <div className="relative mt-1">
                        <input
                          id="reset-confirm-password"
                          type={showConfirmPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          required
                          disabled={submitting}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="Re-enter your new password"
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1220] px-3 py-2.5 pr-10 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-600 dark:focus:border-teal-400 focus:outline-none disabled:bg-slate-50 dark:disabled:bg-[#0E1729]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowConfirmPassword((prev) => !prev)}
                          aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                        >
                          {showConfirmPassword ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={submitting}
                      className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0D9488] dark:bg-teal-600 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 dark:hover:bg-teal-500 disabled:opacity-60 transition-colors"
                    >
                      {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                      {submitting ? 'Updating password...' : 'Update Password'}
                    </button>
                  </form>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
