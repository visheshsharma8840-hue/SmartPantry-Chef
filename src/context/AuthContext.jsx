import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import {
  getAccessToken,
  getRefreshToken,
  getJwtExpiryMs,
  refreshAccessToken,
  setTokens,
  clearAllBrowserSessionData,
  setAuthFailureHandler,
} from '../api/client';
import {
  registerAccount,
  verifyEmailOtp,
  resendEmailOtp,
  loginAccount,
  logoutAccount,
  logoutAllSessions,
  forgotPasswordRequest,
  resetPasswordConfirm,
  fetchCurrentUser,
} from '../services/api';

const AuthContext = createContext(null);

export function AuthProvider({ children, onSessionReset }) {
  const [user, setUser] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [sessionError, setSessionError] = useState(null);
  const [authScreen, setAuthScreen] = useState('login'); // 'login' | 'register' | 'verify-email' | 'forgot-password' | 'reset-password'
  const [pendingEmail, setPendingEmail] = useState('');
  const [authNotice, setAuthNotice] = useState(null);

  const performFullLocalWipe = useCallback(() => {
    clearAllBrowserSessionData();
    setUser(null);
    setSessionError(null);
    if (onSessionReset) onSessionReset();
  }, [onSessionReset]);

  useEffect(() => {
    setAuthFailureHandler(() => {
      performFullLocalWipe();
      setAuthScreen('login');
      setAuthNotice({ type: 'info', text: 'Your session expired. Please sign in again.' });
    });
  }, [performFullLocalWipe]);

  const bootstrapSession = useCallback(async () => {
    setIsLoading(true);
    setSessionError(null);
    const accessToken = getAccessToken();
    const refreshToken = getRefreshToken();

    if (!accessToken && !refreshToken) {
      setIsLoading(false);
      return;
    }

    try {
      // If access token is missing but refresh token exists, rotate cleanly first
      if (!accessToken && refreshToken) {
        await refreshAccessToken();
      }
      const me = await fetchCurrentUser();
      setUser(me);
      setSessionError(null);
    } catch (err) {
      // Only wipe local tokens on genuine 401/403 authentication rejection; keep session alive on transient outages
      if (err?.status === 401 || err?.status === 403) {
        clearAllBrowserSessionData();
        setUser(null);
      } else {
        setSessionError(
          err?.message || 'Unable to reach authentication server right now. Your JWT session is preserved.'
        );
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Validate stored JWT session on mount
  useEffect(() => {
    bootstrapSession();
  }, [bootstrapSession]);

  // Proactive background JWT refresh before the 30-min access token expires & on tab focus
  useEffect(() => {
    if (!user?.id) return;
    let timerId = null;

    const scheduleProactiveRefresh = () => {
      if (timerId) clearTimeout(timerId);
      const token = getAccessToken();
      const expMs = getJwtExpiryMs(token);
      if (!expMs || !getRefreshToken()) return;
      // Refresh 2 minutes before expiry (minimum 5s delay)
      const msUntilRefresh = Math.max(5_000, expMs - Date.now() - 120_000);
      timerId = setTimeout(async () => {
        try {
          await refreshAccessToken();
          scheduleProactiveRefresh();
        } catch {
          // Next API call or visibility check will handle rejection cleanly
        }
      }, msUntilRefresh);
    };

    const handleVisibility = async () => {
      if (document.visibilityState !== 'visible') return;
      const token = getAccessToken();
      const expMs = getJwtExpiryMs(token);
      if (expMs && Date.now() >= expMs - 120_000 && getRefreshToken()) {
        try {
          await refreshAccessToken();
          scheduleProactiveRefresh();
        } catch {
          // Handled cleanly by apiRequest interceptor
        }
      }
    };

    scheduleProactiveRefresh();
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      if (timerId) clearTimeout(timerId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [user?.id]);

  const register = async ({ name, email, password }) => {
    const res = await registerAccount({ name, email, password });
    setPendingEmail(res.email || email.trim().toLowerCase());
    setAuthNotice({
      type: 'success',
      text: 'One-time verification code sent to your email. Once verified, you can sign in with just your password.',
    });
    setAuthScreen('verify-email');
    return res;
  };

  const verifyEmail = async ({ email, otp, rememberMe = true }) => {
    const res = await verifyEmailOtp({ email, otp, remember_me: rememberMe });
    setTokens(res.access_token, res.refresh_token, rememberMe);
    const me = await fetchCurrentUser().catch(() => res.user);
    setUser(me);
    setPendingEmail('');
    setAuthNotice(null);
    return me;
  };

  const resendOtp = async ({ email, purpose = 'verify_email' }) => {
    return resendEmailOtp({ email, purpose });
  };

  const login = async ({ email, password, rememberMe = true }) => {
    try {
      const res = await loginAccount({ email, password, remember_me: rememberMe });
      setTokens(res.access_token, res.refresh_token, rememberMe);
      const me = await fetchCurrentUser().catch(() => res.user);
      setUser(me);
      setAuthNotice(null);
      return me;
    } catch (err) {
      if (err.status === 403 && err.code === 'EMAIL_NOT_VERIFIED') {
        const normalized = email.trim().toLowerCase();
        setPendingEmail(normalized);
        setAuthNotice({
          type: 'warning',
          text: err.data?.otp_sent
            ? 'Email verification is required once to activate your account. A fresh 6-digit code was just sent to your email.'
            : 'Email not verified yet. Enter your 6-digit OTP or tap Resend Code below.',
        });
        setAuthScreen('verify-email');
      }
      throw err;
    }
  };

  const forgotPassword = async ({ email }) => {
    const normalized = email.trim().toLowerCase();
    const res = await forgotPasswordRequest({ email: normalized });
    setPendingEmail(normalized);
    setAuthNotice({
      type: 'info',
      text: 'If an account matches this email, a 6-digit password reset code has been dispatched.',
    });
    setAuthScreen('reset-password');
    return res;
  };

  const resetPassword = async ({ email, otp, new_password }) => {
    const res = await resetPasswordConfirm({ email, otp, new_password });
    setPendingEmail('');
    setAuthNotice({
      type: 'success',
      text: 'Password updated! Sign in with your new credentials.',
    });
    setAuthScreen('login');
    return res;
  };

  const logout = async () => {
    const rt = getRefreshToken();
    try {
      await logoutAccount(rt);
    } catch {
      // Proceed with complete wipe even if network call fails
    }
    performFullLocalWipe();
    setAuthNotice({ type: 'info', text: 'You have been securely signed out.' });
    setAuthScreen('login');
  };

  const logoutAll = async () => {
    try {
      await logoutAllSessions();
    } catch {
      // Proceed with local wipe
    }
    performFullLocalWipe();
    setAuthNotice({
      type: 'info',
      text: 'All active JWT sessions across every device have been revoked.',
    });
    setAuthScreen('login');
  };

  const refreshMe = async () => {
    const me = await fetchCurrentUser();
    setUser(me);
    return me;
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: !!user,
        isLoading,
        sessionError,
        retrySessionBootstrap: bootstrapSession,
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
        logout,
        logoutAll,
        refreshMe,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
