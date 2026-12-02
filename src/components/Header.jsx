import React from 'react';
import {
  Flame,
  Dumbbell,
  UtensilsCrossed,
  Calendar,
  CheckCircle2,
  AlertTriangle,
  LogOut,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export default function Header({
  activeView,
  setActiveView,
  profile,
  sufficiency,
  minimumGap,
}) {
  const { user, logout } = useAuth();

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
    <header className="sticky top-0 z-40 bg-[#0B0F0E]/75 backdrop-blur-xl border-b border-white/10 text-[#F3F7F5]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16 sm:h-20 gap-3">
          {/* Logo & Branding */}
          <div
            className="flex items-center gap-3 cursor-pointer shrink-0"
            onClick={() => setActiveView('dashboard')}
          >
            <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-gradient-to-tr from-emerald-500 via-emerald-400 to-orange-500 flex items-center justify-center shadow-emerald-glow text-[#0B0F0E] font-black text-xl">
              ⚡
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg sm:text-xl font-extrabold tracking-tight text-[#F3F7F5]">
                  NutriForge
                </h1>
                <span className="hidden sm:inline-block text-[10px] uppercase font-bold tracking-widest px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-400/25">
                  Deterministic
                </span>
              </div>
              <p className="text-[11px] text-[#A3B5AD] hidden sm:block">
                Pantry, Budget-Gap & Physique Planner
              </p>
            </div>
          </div>

          {/* Quick Status Badges */}
          <div className="hidden xl:flex items-center gap-2.5 text-xs">
            {profile && (
              <div className="flex items-center gap-2 bg-[#111715]/80 border border-white/10 px-3 py-1.5 rounded-xl">
                <span
                  className={`font-bold text-xs flex items-center gap-1 ${
                    profile.diet_type === 'veg'
                      ? 'text-emerald-400'
                      : profile.diet_type === 'eggetarian'
                      ? 'text-orange-400'
                      : 'text-rose-400'
                  }`}
                >
                  <span>
                    {profile.diet_type === 'veg'
                      ? '🌱 Pure Veg'
                      : profile.diet_type === 'eggetarian'
                      ? '🥚 Veg + Eggs'
                      : '🥩 Non-Veg'}
                  </span>
                </span>
                <span className="text-white/15">|</span>
                <span className="font-bold uppercase text-orange-400 tracking-wide">
                  {profile.goal?.replace('_', ' ')}
                </span>
                <span className="text-white/15">|</span>
                <span className="text-[#F3F7F5] font-mono-num font-medium">
                  {profile.weight_kg}kg → {profile.target_weight_kg}kg
                </span>
              </div>
            )}

            {sufficiency && (
              <div
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border font-semibold ${
                  isSufficient
                    ? 'bg-emerald-950/50 text-emerald-300 border-emerald-400/30'
                    : 'bg-orange-950/50 text-orange-300 border-orange-400/30'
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
              const isTrainingTab = v.id === 'workouts';
              return (
                <button
                  key={v.id}
                  onClick={() => setActiveView(v.id)}
                  className={`px-2.5 sm:px-3.5 py-2 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5 ${
                    active
                      ? isTrainingTab
                        ? 'bg-gradient-to-r from-orange-500 to-orange-600 text-white shadow-copper-glow font-bold'
                        : 'bg-gradient-to-r from-emerald-500 to-emerald-400 text-[#0B0F0E] shadow-emerald-glow font-bold'
                      : 'text-[#A3B5AD] hover:text-[#F3F7F5] hover:bg-white/5 border border-transparent hover:border-white/10'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="hidden lg:inline">{v.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Authenticated User Pill & Logout */}
          {user && (
            <div className="flex items-center gap-2 pl-2 border-l border-white/10 shrink-0">
              <div className="hidden sm:flex items-center gap-2 bg-[#111715]/80 border border-white/10 px-2.5 py-1.5 rounded-xl">
                <div className="w-6 h-6 rounded-lg bg-gradient-to-tr from-emerald-500 to-orange-500 text-[#0B0F0E] font-black text-[11px] flex items-center justify-center">
                  {getInitials(user.name)}
                </div>
                <span className="text-xs font-semibold text-[#F3F7F5] max-w-[100px] truncate">
                  {user.name}
                </span>
              </div>

              <button
                type="button"
                onClick={logout}
                title="Sign out"
                className="px-2.5 sm:px-3 py-2 rounded-xl bg-white/5 hover:bg-rose-500/20 border border-white/10 hover:border-rose-400/40 text-xs font-bold text-[#A3B5AD] hover:text-rose-200 transition-all flex items-center gap-1.5"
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
