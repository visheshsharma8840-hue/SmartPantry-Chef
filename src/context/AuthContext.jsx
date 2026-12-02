import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import {
  getAccessToken,
  getRefreshToken,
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
  forgotPasswordRequest,
  resetPasswordConfirm,
  fetchCurrentUser,
} from '../services/api';

const AuthContext = createContext(null);

export function AuthProvider({ children, onSessionReset }) {
  const [user, setUser] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [authScreen, setAuthScreen] = useState('login'); // 'login' | 'register' | 'verify-email' | 'forgot-password' | 'reset-password'
  const [pendingEmail, setPendingEmail] = useState('');
  const [authNotice, setAuthNotice] = useState(null);

  const performFullLocalWipe = useCallback(() => {
    clearAllBrowserSessionData();
    setUser(null);
    if (onSessionReset) onSessionReset();
  }, [onSessionReset]);

  useEffect(() => {
    setAuthFailureHandler(() => {
      performFullLocalWipe();
      setAuthScreen('login');
      setAuthNotice({ type: 'info', text: 'Your session expired. Please sign in again.' });
    });
  }, [performFullLocalWipe]);

  // Validate stored session on mount
  useEffect(() => {
    let mounted = true;
    async function bootstrapSession() {
      const token = getAccessToken();
      if (!token) {
        if (mounted) setIsLoading(false);
        return;
      }
      try {
        const me = await fetchCurrentUser();
        if (mounted) {
          setUser(me);
        }
      } catch (err) {
        clearAllBrowserSessionData();
        if (mounted) setUser(null);
      } finally {
        if (mounted) setIsLoading(false);
      }
    }
    bootstrapSession();
    return () => {
      mounted = false;
    };
  }, []);

  const register = async ({ name, email, password }) => {
    const res = await registerAccount({ name, email, password });
    setPendingEmail(res.email || email.trim().toLowerCase());
    setAuthNotice({
      type: 'success',
      text: 'Verification code sent to your email. Check your inbox (or dev logs).',
    });
    setAuthScreen('verify-email');
    return res;
  };

  const verifyEmail = async ({ email, otp }) => {
    const res = await verifyEmailOtp({ email, otp });
    setTokens(res.access_token, res.refresh_token);
    const me = await fetchCurrentUser().catch(() => res.user);
    setUser(me);
    setPendingEmail('');
    setAuthNotice(null);
    return me;
  };

  const resendOtp = async ({ email, purpose = 'verify_email' }) => {
    return resendEmailOtp({ email, purpose });
  };

  const login = async ({ email, password }) => {
    try {
      const res = await loginAccount({ email, password });
      setTokens(res.access_token, res.refresh_token);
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
          text: 'Your email is not verified yet. Enter your 6-digit OTP or request a fresh code.',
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
