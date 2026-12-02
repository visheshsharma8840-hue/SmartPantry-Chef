import React, { useState, useEffect } from 'react';
import {
  Mail,
  Lock,
  User,
  Eye,
  EyeOff,
  ArrowRight,
  ArrowLeft,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Loader2,
  RefreshCw,
  KeyRound,
  Sparkles,
  Palette,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { usePhotoTheme } from '../context/PhotoThemeContext';
import { fetchBackendHealth } from '../services/api';
import OtpInput from './OtpInput';

export default function AuthViews() {
  const {
    authScreen,
    setAuthScreen,
    pendingEmail,
    setPendingEmail,
    authNotice,
    setAuthNotice,
    register,
    verifyEmail,
    resendOtp,
    login,
    forgotPassword,
    resetPassword,
  } = useAuth();

  const { shufflePhoto, activePalette } = usePhotoTheme();

  const [name, setName] = useState('');
  const [email, setEmail] = useState(pendingEmail || '');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewPw, setShowNewPw] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);
  const [ephemeralDbWarning, setEphemeralDbWarning] = useState(false);
  const [otpShake, setOtpShake] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);

  useEffect(() => {
    let active = true;
    fetchBackendHealth()
      .then((res) => {
        if (active && res?.ephemeral_warning) {
          setEphemeralDbWarning(true);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (pendingEmail) {
      setEmail(pendingEmail);
    }
  }, [pendingEmail]);

  useEffect(() => {
    setErrorMsg(null);
    setOtpShake(false);
  }, [authScreen]);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = setInterval(() => {
      setCooldownSeconds((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSeconds]);

  const pwRules = (val) => [
    { ok: val.length >= 8, label: 'At least 8 characters' },
    { ok: /[A-Za-z]/.test(val), label: 'Contains a letter (A–Z)' },
    { ok: /[0-9]/.test(val), label: 'Contains a number (0–9)' },
  ];

  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg(null);
    setIsSubmitting(true);
    try {
      await login({ email, password, rememberMe });
    } catch (err) {
      if (err.code !== 'EMAIL_NOT_VERIFIED') {
        setErrorMsg(err.message || 'Sign in failed');
      } else {
        setOtp('');
        if (err.data?.otp_sent) {
          setCooldownSeconds(60);
        }
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRegisterSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg(null);
    const rulesOk = pwRules(password).every((r) => r.ok);
    if (!rulesOk) {
      setErrorMsg('Please satisfy all password security rules.');
      return;
    }
    setIsSubmitting(true);
    try {
      await register({ name, email, password });
      setOtp('');
      setCooldownSeconds(60);
    } catch (err) {
      setErrorMsg(err.message || 'Could not create account');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVerifyEmailSubmit = async (e) => {
    e.preventDefault();
    if (otp.length !== 6) {
      setOtpShake(true);
      setErrorMsg('Please enter all 6 verification digits.');
      return;
    }
    setErrorMsg(null);
    setOtpShake(false);
    setIsSubmitting(true);
    try {
      await verifyEmail({ email: pendingEmail || email, otp, rememberMe });
    } catch (err) {
      setOtpShake(true);
      setErrorMsg(err.message || 'Verification failed');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResendOtp = async (purpose) => {
    if (cooldownSeconds > 0) return;
    setErrorMsg(null);
    setIsSubmitting(true);
    try {
      await resendOtp({ email: pendingEmail || email, purpose });
      setCooldownSeconds(60);
      setAuthNotice({
        type: 'success',
        text: 'A fresh 6-digit verification code has been dispatched.',
      });
    } catch (err) {
      setErrorMsg(err.message || 'Unable to resend code right now.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleForgotSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg(null);
    setIsSubmitting(true);
    try {
      await forgotPassword({ email });
      setOtp('');
      setNewPassword('');
      setCooldownSeconds(60);
    } catch (err) {
      setErrorMsg(err.message || 'Could not initiate password reset.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetSubmit = async (e) => {
    e.preventDefault();
    if (otp.length !== 6) {
      setOtpShake(true);
      setErrorMsg('Please enter the 6-digit code sent to your email.');
      return;
    }
    if (!pwRules(newPassword).every((r) => r.ok)) {
      setErrorMsg('New password must satisfy all security rules.');
      return;
    }
    setErrorMsg(null);
    setOtpShake(false);
    setIsSubmitting(true);
    try {
      await resetPassword({
        email: pendingEmail || email,
        otp,
        new_password: newPassword,
      });
      setPassword('');
    } catch (err) {
      setOtpShake(true);
      setErrorMsg(err.message || 'Password reset failed.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="relative z-10 min-h-screen flex flex-col items-center justify-center px-4 py-12">
      {/* Top-Right Backdrop & Adaptive Palette Shuffler */}
      <button
        type="button"
        onClick={() => shufflePhoto('all')}
        className="fixed top-4 right-4 z-20 glass-subcard px-3.5 py-2 rounded-2xl text-xs font-bold theme-accent-text flex items-center gap-2 hover:scale-105 transition-transform"
        title="Cycle photo backdrop & adaptive theme"
      >
        <Palette className="w-4 h-4" />
        <span className="hidden sm:inline">{activePalette?.label || 'Shuffle Theme'}</span>
      </button>

      {/* Floating Brand Pill */}
      <div className="mb-8 flex flex-col items-center text-center space-y-2 animate-fade-in">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl theme-accent-bg flex items-center justify-center font-black text-xl">
            ⚡
          </div>
          <div className="text-left">
            <h1 className="text-2xl font-black tracking-tight text-[#F3F7F5]">
              NutriForge
            </h1>
            <p className="text-xs font-medium text-[#D5E2DC]">
              Deterministic Pantry, Macros & Physique Platform
            </p>
          </div>
        </div>
      </div>

      {/* Main Frosted Glass Auth Card */}
      <div className="w-full max-w-md glass-card rounded-3xl p-7 sm:p-8 space-y-6 animate-fade-in">
        {ephemeralDbWarning && (
          <div className="p-3.5 rounded-2xl bg-amber-950/75 border border-amber-400/45 text-amber-200 text-xs flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" />
            <span className="leading-relaxed">
              Backend is currently running on temporary Render storage (<code className="font-mono">DATABASE_URL</code> not set). Set <code className="font-mono">DATABASE_URL</code> in Render to a free PostgreSQL DB (Neon/Supabase/Render) so accounts never reset after idle sleep.
            </span>
          </div>
        )}

        {authNotice && (
          <div className="p-3.5 rounded-2xl theme-accent-badge text-xs flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 theme-accent-text" />
            <span className="leading-relaxed">{authNotice.text}</span>
          </div>
        )}

        {errorMsg && (
          <div className="p-3.5 rounded-2xl bg-rose-950/75 border border-rose-400/45 text-rose-200 text-xs flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
            <span className="leading-relaxed font-medium">{errorMsg}</span>
          </div>
        )}

        {/* SIGN IN */}
        {authScreen === 'login' && (
          <form onSubmit={handleLoginSubmit} className="space-y-5">
            <div>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h2 className="text-xl font-extrabold text-[#F3F7F5]">Welcome back</h2>
                <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full theme-accent-badge">
                  Password Sign-In • No OTP
                </span>
              </div>
              <p className="text-xs text-[#D5E2DC] mt-1">
                Sign in with your password. Email OTP is only asked once when creating your account.
              </p>
            </div>

            <div className="space-y-4">
              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-[#D5E2DC]">
                  Email Address
                </label>
                <div className="relative mt-1.5">
                  <Mail className="w-4 h-4 text-[#A3B5AD] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full pl-10 pr-4 py-3 theme-input rounded-2xl text-sm placeholder-[#A3B5AD]/55"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-[#D5E2DC]">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthNotice(null);
                      setAuthScreen('forgot-password');
                    }}
                    className="text-xs font-semibold theme-accent-text hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative mt-1.5">
                  <Lock className="w-4 h-4 text-[#A3B5AD] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPw ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full pl-10 pr-11 py-3 theme-input rounded-2xl text-sm placeholder-[#A3B5AD]/55"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw(!showPw)}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#A3B5AD] hover:text-[#F3F7F5]"
                    aria-label={showPw ? 'Hide password' : 'Show password'}
                  >
                    {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>

            <label className="flex items-center justify-between gap-2 text-xs text-[#D5E2DC] cursor-pointer select-none px-1">
              <span className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="w-4 h-4 rounded accent-emerald-500 cursor-pointer"
                />
                <span>Keep me signed in (30 days)</span>
              </span>
              <span className="text-[10px] font-semibold theme-accent-text">JWT Session</span>
            </label>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-3.5 rounded-2xl theme-accent-bg font-extrabold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
              <span>{isSubmitting ? 'Signing In...' : 'Sign In with Password'}</span>
              {!isSubmitting && <ArrowRight className="w-4 h-4" />}
            </button>

            <div className="pt-2 border-t border-white/15 text-center text-xs text-[#D5E2DC]">
              New to NutriForge?{' '}
              <button
                type="button"
                onClick={() => {
                  setAuthNotice(null);
                  setAuthScreen('register');
                }}
                className="font-bold theme-accent-text hover:underline"
              >
                Create an account
              </button>
            </div>
          </form>
        )}

        {/* CREATE ACCOUNT */}
        {authScreen === 'register' && (
          <form onSubmit={handleRegisterSubmit} className="space-y-5">
            <div>
              <h2 className="text-xl font-extrabold text-[#F3F7F5]">Create your account</h2>
              <p className="text-xs text-[#D5E2DC] mt-1">
                Verified via 6-digit email OTP. Zero cross-account exposure.
              </p>
            </div>

            <div className="space-y-4">
              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-[#D5E2DC]">
                  Full Name
                </label>
                <div className="relative mt-1.5">
                  <User className="w-4 h-4 text-[#A3B5AD] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    minLength={2}
                    placeholder="Alex Sharma"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full pl-10 pr-4 py-3 theme-input rounded-2xl text-sm placeholder-[#A3B5AD]/55"
                  />
                </div>
              </div>

              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-[#D5E2DC]">
                  Email Address
                </label>
                <div className="relative mt-1.5">
                  <Mail className="w-4 h-4 text-[#A3B5AD] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full pl-10 pr-4 py-3 theme-input rounded-2xl text-sm placeholder-[#A3B5AD]/55"
                  />
                </div>
              </div>

              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-[#D5E2DC]">
                  Password
                </label>
                <div className="relative mt-1.5">
                  <Lock className="w-4 h-4 text-[#A3B5AD] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPw ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    placeholder="Create strong password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full pl-10 pr-11 py-3 theme-input rounded-2xl text-sm placeholder-[#A3B5AD]/55"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw(!showPw)}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#A3B5AD] hover:text-[#F3F7F5]"
                  >
                    {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                <div className="mt-2.5 grid grid-cols-1 gap-1.5 glass-subcard rounded-xl p-2.5">
                  {pwRules(password).map((rule) => (
                    <div
                      key={rule.label}
                      className={`text-[11px] flex items-center gap-1.5 font-medium transition-colors ${
                        rule.ok ? 'theme-accent-text' : 'text-[#A3B5AD]/75'
                      }`}
                    >
                      <CheckCircle2 className={`w-3.5 h-3.5 ${rule.ok ? 'opacity-100' : 'opacity-30'}`} />
                      <span>{rule.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-3.5 rounded-2xl theme-accent-bg font-extrabold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              <span>{isSubmitting ? 'Creating Account...' : 'Create Account & Send OTP'}</span>
            </button>

            <div className="pt-2 border-t border-white/15 text-center text-xs text-[#D5E2DC]">
              Already have an account?{' '}
              <button
                type="button"
                onClick={() => {
                  setAuthNotice(null);
                  setAuthScreen('login');
                }}
                className="font-bold theme-accent-text hover:underline"
              >
                Sign in
              </button>
            </div>
          </form>
        )}

        {/* VERIFY EMAIL OTP */}
        {authScreen === 'verify-email' && (
          <form onSubmit={handleVerifyEmailSubmit} className="space-y-6">
            <div className="text-center space-y-1.5">
              <div className="w-12 h-12 rounded-2xl theme-accent-badge flex items-center justify-center mx-auto mb-2">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <h2 className="text-xl font-extrabold text-[#F3F7F5]">Verify your email</h2>
              <p className="text-xs text-[#D5E2DC]">
                Enter the 6-digit code sent to{' '}
                <strong className="text-[#F3F7F5]">{pendingEmail || email}</strong>
              </p>
            </div>

            <OtpInput
              value={otp}
              onChange={(val) => {
                setOtp(val);
                setOtpShake(false);
              }}
              hasError={otpShake}
              disabled={isSubmitting}
            />

            <label className="flex items-center justify-between gap-2 text-xs text-[#D5E2DC] cursor-pointer select-none px-1">
              <span className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="w-4 h-4 rounded accent-emerald-500 cursor-pointer"
                />
                <span>Keep me signed in on this browser (30 days)</span>
              </span>
            </label>

            <button
              type="submit"
              disabled={isSubmitting || otp.length !== 6}
              className="w-full py-3.5 rounded-2xl theme-accent-bg font-extrabold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
              <span>{isSubmitting ? 'Verifying...' : 'Verify & Enter NutriForge'}</span>
            </button>

            <div className="flex items-center justify-between text-xs pt-2 border-t border-white/15">
              <button
                type="button"
                onClick={() => handleResendOtp('verify_email')}
                disabled={cooldownSeconds > 0 || isSubmitting}
                className="font-bold theme-accent-text disabled:opacity-50 flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>
                  {cooldownSeconds > 0 ? `Resend in ${cooldownSeconds}s` : 'Resend Code'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setPendingEmail('');
                  setAuthNotice(null);
                  setAuthScreen('login');
                }}
                className="text-[#D5E2DC] hover:text-[#F3F7F5] flex items-center gap-1 font-semibold"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Sign In</span>
              </button>
            </div>
          </form>
        )}

        {/* FORGOT PASSWORD */}
        {authScreen === 'forgot-password' && (
          <form onSubmit={handleForgotSubmit} className="space-y-5">
            <div>
              <div className="w-11 h-11 rounded-2xl theme-accent-badge flex items-center justify-center mb-3">
                <KeyRound className="w-5 h-5" />
              </div>
              <h2 className="text-xl font-extrabold text-[#F3F7F5]">Reset your password</h2>
              <p className="text-xs text-[#D5E2DC] mt-1">
                We will email you a single-use 6-digit security code valid for 10 minutes.
              </p>
            </div>

            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-[#D5E2DC]">
                Registered Email
              </label>
              <div className="relative mt-1.5">
                <Mail className="w-4 h-4 text-[#A3B5AD] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full pl-10 pr-4 py-3 theme-input rounded-2xl text-sm placeholder-[#A3B5AD]/55"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-3.5 rounded-2xl theme-accent-bg font-extrabold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
              <span>{isSubmitting ? 'Sending Code...' : 'Send Reset OTP'}</span>
            </button>

            <div className="pt-2 border-t border-white/15 text-center">
              <button
                type="button"
                onClick={() => {
                  setAuthNotice(null);
                  setAuthScreen('login');
                }}
                className="text-xs font-semibold text-[#D5E2DC] hover:text-[#F3F7F5] inline-flex items-center gap-1"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Sign In</span>
              </button>
            </div>
          </form>
        )}

        {/* RESET PASSWORD */}
        {authScreen === 'reset-password' && (
          <form onSubmit={handleResetSubmit} className="space-y-5">
            <div className="text-center space-y-1">
              <h2 className="text-xl font-extrabold text-[#F3F7F5]">Confirm Password Reset</h2>
              <p className="text-xs text-[#D5E2DC]">
                Enter the 6-digit OTP sent to <strong className="text-[#F3F7F5]">{pendingEmail || email}</strong>
              </p>
            </div>

            <OtpInput
              value={otp}
              onChange={(val) => {
                setOtp(val);
                setOtpShake(false);
              }}
              hasError={otpShake}
              disabled={isSubmitting}
            />

            <div>
              <label className="text-[11px] font-bold uppercase tracking-wider text-[#D5E2DC]">
                New Password
              </label>
              <div className="relative mt-1.5">
                <Lock className="w-4 h-4 text-[#A3B5AD] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type={showNewPw ? 'text' : 'password'}
                  required
                  placeholder="Enter new strong password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full pl-10 pr-11 py-3 theme-input rounded-2xl text-sm placeholder-[#A3B5AD]/55"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPw(!showNewPw)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#A3B5AD] hover:text-[#F3F7F5]"
                >
                  {showNewPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <div className="mt-2 grid grid-cols-1 gap-1 glass-subcard rounded-xl p-2.5">
                {pwRules(newPassword).map((rule) => (
                  <div
                    key={rule.label}
                    className={`text-[11px] flex items-center gap-1.5 font-medium ${
                      rule.ok ? 'theme-accent-text' : 'text-[#A3B5AD]/75'
                    }`}
                  >
                    <CheckCircle2 className={`w-3.5 h-3.5 ${rule.ok ? 'opacity-100' : 'opacity-30'}`} />
                    <span>{rule.label}</span>
                  </div>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting || otp.length !== 6}
              className="w-full py-3.5 rounded-2xl theme-accent-bg font-extrabold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
              <span>{isSubmitting ? 'Resetting Password...' : 'Reset Password'}</span>
            </button>

            <div className="flex items-center justify-between text-xs pt-2 border-t border-white/15">
              <button
                type="button"
                onClick={() => handleResendOtp('reset_password')}
                disabled={cooldownSeconds > 0 || isSubmitting}
                className="font-bold theme-accent-text disabled:opacity-50 flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>
                  {cooldownSeconds > 0 ? `Resend in ${cooldownSeconds}s` : 'Resend Code'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setAuthScreen('login')}
                className="text-[#D5E2DC] hover:text-[#F3F7F5] font-semibold"
              >
                Back to Sign In
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
