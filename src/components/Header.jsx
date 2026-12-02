import React, { useState, useEffect, useRef } from 'react';
import {
  Flame,
  Dumbbell,
  UtensilsCrossed,
  Calendar,
  CheckCircle2,
  AlertTriangle,
  LogOut,
  Palette,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { usePhotoTheme } from '../context/PhotoThemeContext';
import { fetchActiveSessions } from '../services/api';

export default function Header({
  activeView,
  setActiveView,
  profile,
  sufficiency,
  minimumGap,
}) {
  const { user, logout, logoutAll } = useAuth();
  const { shufflePhoto, activePalette } = usePhotoTheme();
  const [secOpen, setSecOpen] = useState(false);
  const [sessionInfo, setSessionInfo] = useState(null);
  const secRef = useRef(null);

  useEffect(() => {
    if (!secOpen) return;
    fetchActiveSessions().then(setSessionInfo).catch(() => {});
    const onDocClick = (e) => {
      if (secRef.current && !secRef.current.contains(e.target)) {
        setSecOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [secOpen]);

  const views = [
    { id: 'wizard', label: '1. Biometrics & Pantry', icon: Dumbbell },
    { id: 'dashboard', label: '2. Roadmap & Macros', icon: Flame },
    { id: 'meals', label: '3. Meal Timetable', icon: UtensilsCrossed },
    { id: 'workouts', label: '4. Workout Plan', icon: Calendar },
  ];

  const isSufficient = sufficiency?.is_sufficient;
  const gapCost = minimumGap?.min_gap_cost_inr || 0;

  const getInitials = (name) => {
    if (!name) return 'U';
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return name.slice(0, 2).toUpperCase();
  };

  return (
    <header className="sticky top-0 z-40 theme-header text-[#F3F7F5]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16 sm:h-20 gap-3">
          {/* Logo & Branding */}
          <div
            className="flex items-center gap-3 cursor-pointer shrink-0"
            onClick={() => setActiveView('dashboard')}
          >
            <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl theme-accent-bg flex items-center justify-center font-black text-xl">
              ⚡
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg sm:text-xl font-extrabold tracking-tight text-[#F3F7F5]">
                  NutriForge
                </h1>
                <span className="hidden sm:inline-block text-[10px] uppercase font-bold tracking-widest px-2 py-0.5 rounded-full theme-accent-badge">
                  Deterministic
                </span>
              </div>
              <p className="text-[11px] text-[#D5E2DC] hidden sm:block">
                Pantry, Budget-Gap & Physique Planner
              </p>
            </div>
          </div>

          {/* Quick Status Badges */}
          <div className="hidden xl:flex items-center gap-2.5 text-xs">
            {profile && (
              <div className="flex items-center gap-2 glass-subcard px-3 py-1.5 rounded-xl">
                <span className="font-bold text-xs flex items-center gap-1 theme-accent-text">
                  <span>
                    {profile.diet_type === 'veg'
                      ? '🌱 Pure Veg'
                      : profile.diet_type === 'eggetarian'
                      ? '🥚 Veg + Eggs'
                      : '🥩 Non-Veg'}
                  </span>
                </span>
                <span className="text-white/20">|</span>
                <span className="font-bold uppercase theme-accent-text tracking-wide">
                  {profile.goal?.replace('_', ' ')}
                </span>
                <span className="text-white/20">|</span>
                <span className="text-[#F3F7F5] font-mono-num font-medium">
                  {profile.weight_kg}kg → {profile.target_weight_kg}kg
                </span>
              </div>
            )}

            {sufficiency && (
              <div
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border font-semibold ${
                  isSufficient
                    ? 'bg-emerald-950/60 text-emerald-300 border-emerald-400/35'
                    : 'theme-accent-badge'
                }`}
              >
                {isSufficient ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Pantry 100% Sufficient (₹0)</span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>Min Gap: ₹{gapCost}</span>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Navigation View Selector */}
          <nav className="flex items-center gap-1 sm:gap-1.5">
            {views.map((v) => {
              const active = activeView === v.id;
              const Icon = v.icon;
              return (
                <button
                  key={v.id}
                  onClick={() => setActiveView(v.id)}
                  className={`px-2.5 sm:px-3.5 py-2 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5 ${
                    active
                      ? 'theme-accent-bg font-bold'
                      : 'text-[#D5E2DC] hover:text-[#F3F7F5] hover:bg-white/10 border border-transparent hover:border-white/15'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="hidden lg:inline">{v.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Theme Photo Shuffler + Authenticated User Pill & Logout */}
          {user && (
            <div className="flex items-center gap-2 pl-2 border-l border-white/15 shrink-0">
              <button
                type="button"
                onClick={() => shufflePhoto()}
                title={`Switch backdrop & palette (${activePalette?.label || 'Photo Theme'})`}
                className="p-2 rounded-xl glass-subcard hover:theme-accent-border text-xs font-bold theme-accent-text transition-all flex items-center gap-1.5"
              >
                <Palette className="w-4 h-4" />
              </button>

              <div className="relative" ref={secRef}>
                <button
                  type="button"
                  onClick={() => setSecOpen((o) => !o)}
                  title="JWT Session & Security Status"
                  className="hidden sm:flex items-center gap-2 glass-subcard px-2.5 py-1.5 rounded-xl hover:theme-accent-border transition-all"
                >
                  <div className="w-6 h-6 rounded-lg theme-accent-bg font-black text-[11px] flex items-center justify-center">
                    {getInitials(user.name)}
                  </div>
                  <span className="text-xs font-semibold text-[#F3F7F5] max-w-[90px] truncate">
                    {user.name}
                  </span>
                  <ShieldCheck className="w-3.5 h-3.5 theme-accent-text shrink-0" />
                </button>

                {secOpen && (
                  <div className="absolute right-0 mt-2 w-64 glass-card rounded-2xl p-3.5 space-y-2.5 z-50 border border-white/15 shadow-2xl text-xs">
                    <div className="flex items-center justify-between border-b border-white/10 pb-2">
                      <span className="font-bold text-[#F3F7F5] flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4 theme-accent-text" />
                        JWT Session Active
                      </span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full theme-accent-badge">
                        HS256 + Cookie
                      </span>
                    </div>
                    <div className="text-[11px] text-[#D5E2DC] space-y-1">
                      <div className="truncate font-semibold text-[#F3F7F5]">{user.email}</div>
                      <div>Email Verified: Yes (No OTP on sign-in)</div>
                      {sessionInfo && (
                        <div>
                          Active Devices: <strong className="text-[#F3F7F5]">{sessionInfo.active_sessions}</strong>
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSecOpen(false);
                        logoutAll();
                      }}
                      className="w-full py-2 px-3 rounded-xl bg-rose-950/70 hover:bg-rose-900/80 border border-rose-400/35 text-rose-200 font-bold text-[11px] transition-colors"
                    >
                      Revoke All Devices & Sign Out
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={logout}
                title="Sign out"
                className="px-2.5 sm:px-3 py-2 rounded-xl bg-white/5 hover:bg-rose-500/25 border border-white/15 hover:border-rose-400/45 text-xs font-bold text-[#D5E2DC] hover:text-rose-100 transition-all flex items-center gap-1.5"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Logout</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
