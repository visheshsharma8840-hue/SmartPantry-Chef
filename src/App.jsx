import React, { useState, useEffect } from 'react';
import Header from './components/Header';
import OnboardingWizard from './components/OnboardingWizard';
import DashboardView from './components/DashboardView';
import MealPlanView from './components/MealPlanView';
import WorkoutView from './components/WorkoutView';
import ContextualBackdrop from './components/ContextualBackdrop';
import AuthViews from './components/AuthViews';
import { AuthProvider, useAuth } from './context/AuthContext';
import { PhotoThemeProvider } from './context/PhotoThemeContext';

import {
  fetchFoods,
  fetchProfile,
  saveProfile,
  fetchPantry,
  savePantry,
  fetchSavedPlan,
  generateFullPlan,
  upgradeBudget,
} from './services/api';

import defaultFoods from './data/defaultFoods.json';
import confetti from 'canvas-confetti';
import { Loader2 } from 'lucide-react';

const DEFAULT_PROFILE = {
  age: 24,
  sex: 'male',
  height_cm: 175.0,
  weight_kg: 72.0,
  activity_level: 'moderate',
  goal: 'lean_bulk',
  target_weight_kg: 76.0,
  diet_type: 'veg',
  body_comp_mode: 'quick',
  body_fat_pct: null,
  skeletal_muscle_pct: null,
  workout_environment: 'without_gym',
  experience_level: 'beginner',
  days_per_week: 4,
  extra_budget_inr: 0.0,
};

const DEFAULT_PANTRY = {
  rice_white: 1000.0,
  wheat_atta: 1000.0,
  moong_dal: 500.0,
  onion: 500.0,
  tomato: 500.0,
  milk: 1000.0,
  mustard_oil: 250.0,
  spices_basic: 100.0,
};

function AuthenticatedWorkspace() {
  const {
    user,
    isAuthenticated,
    isLoading: authLoading,
    sessionError,
    retrySessionBootstrap,
    logout,
  } = useAuth();

  const [activeView, setActiveView] = useState('wizard');
  const [wizardStep, setWizardStep] = useState(1);
  const [foods, setFoods] = useState(defaultFoods);
  const [backendError, setBackendError] = useState(null);
  const [profile, setProfile] = useState(DEFAULT_PROFILE);
  const [pantry, setPantry] = useState(DEFAULT_PANTRY);
  const [planData, setPlanData] = useState(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isWorkspaceLoading, setIsWorkspaceLoading] = useState(false);

  // Reset all in-memory user data when user logs out or switches
  useEffect(() => {
    if (!isAuthenticated) {
      setProfile(DEFAULT_PROFILE);
      setPantry(DEFAULT_PANTRY);
      setPlanData(null);
      setActiveView('wizard');
      setWizardStep(1);
      setBackendError(null);
    }
  }, [isAuthenticated]);

  // Fetch isolated data whenever authenticated user changes
  useEffect(() => {
    if (!isAuthenticated || !user?.id) return;
    let mounted = true;

    async function loadUserWorkspace() {
      setIsWorkspaceLoading(true);
      setBackendError(null);
      try {
        const [foodsRes, profRes, pantryRes, savedPlanRes] = await Promise.all([
          fetchFoods(),
          fetchProfile().catch(() => null),
          fetchPantry().catch(() => null),
          fetchSavedPlan().catch(() => null),
        ]);

        if (!mounted) return;
        if (Array.isArray(foodsRes) && foodsRes.length > 0) setFoods(foodsRes);

        const resolvedProfile = profRes?.age ? profRes : DEFAULT_PROFILE;
        const resolvedPantry =
          pantryRes?.pantry && Object.keys(pantryRes.pantry).length > 0
            ? pantryRes.pantry
            : DEFAULT_PANTRY;

        setProfile(resolvedProfile);
        setPantry(resolvedPantry);

        if (savedPlanRes?.plan && Array.isArray(savedPlanRes.plan.meal_plan)) {
          setPlanData(savedPlanRes.plan);
          if (user.has_profile) {
            setActiveView('dashboard');
          }
        } else if (user.has_profile) {
          const initialPlan = await generateFullPlan({
            profile: resolvedProfile,
            pantry: resolvedPantry,
            extra_budget_inr: resolvedProfile.extra_budget_inr || 0.0,
          });
          if (mounted && initialPlan && Array.isArray(initialPlan.meal_plan)) {
            setPlanData(initialPlan);
            setActiveView('dashboard');
          }
        } else {
          setActiveView('wizard');
        }
      } catch (err) {
        console.warn('Workspace load error:', err);
      } finally {
        if (mounted) setIsWorkspaceLoading(false);
      }
    }

    loadUserWorkspace();
    return () => {
      mounted = false;
    };
  }, [isAuthenticated, user?.id, user?.has_profile]);

  const handleGeneratePlan = async () => {
    setIsGenerating(true);
    setBackendError(null);
    try {
      await Promise.all([
        saveProfile(profile),
        savePantry(
          Object.entries(pantry).map(([food_id, quantity]) => {
            const f = foods.find((item) => item.id === food_id);
            return { food_id, quantity, unit: f?.unit || 'g' };
          })
        ),
      ]);

      const res = await generateFullPlan({
        profile,
        pantry,
        extra_budget_inr: profile.extra_budget_inr || 0.0,
      });

      setPlanData(res);
      setActiveView('dashboard');

      try {
        confetti({
          particleCount: 50,
          spread: 60,
          origin: { y: 0.7 },
        });
      } catch {}
    } catch (err) {
      console.error('Plan generation failed:', err);
      setBackendError(err.message || 'Could not generate plan. Please verify your connection.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleExtraBudgetChange = async (newVal) => {
    try {
      const updatedProfile = { ...profile, extra_budget_inr: newVal };
      setProfile(updatedProfile);

      const res = await upgradeBudget({
        profile: updatedProfile,
        pantry,
        extra_budget_inr: newVal,
      });

      if (res && Array.isArray(res.meal_plan)) {
        setPlanData((prev) =>
          prev
            ? {
                ...prev,
                extra_budget: res.extra_budget,
                meal_plan: res.meal_plan,
              }
            : prev
        );
      }
    } catch (err) {
      console.error('Budget upgrade failed:', err);
      setBackendError(err?.message || 'Unable to upgrade budget right now.');
    }
  };

  const handleRefreshPlan = async () => {
    setIsGenerating(true);
    try {
      const res = await generateFullPlan({
        profile,
        pantry,
        extra_budget_inr: profile.extra_budget_inr || 0.0,
      });
      if (res && Array.isArray(res.meal_plan)) {
        setPlanData(res);
      }
    } catch (err) {
      console.error('Refresh plan error:', err);
      setBackendError(err?.message || 'Unable to refresh meal plan right now.');
    } finally {
      setIsGenerating(false);
    }
  };

  // Determine photo category & backdrop variant from current view
  const getBackdropVariant = () => {
    if (!isAuthenticated) return 'auth';
    if (activeView === 'meals') return 'meals';
    if (activeView === 'workouts') {
      const env = planData?.workout_plan?.environment || profile.workout_environment;
      return env === 'with_gym' ? 'workout-gym' : 'workout-home';
    }
    if (activeView === 'wizard') {
      if (wizardStep === 2) return 'pantry';
      if (wizardStep === 3) {
        return profile.workout_environment === 'with_gym' ? 'workout-gym' : 'workout-home';
      }
      return 'dashboard';
    }
    return 'dashboard';
  };

  return (
    <PhotoThemeProvider variant={getBackdropVariant()}>
      {authLoading || isWorkspaceLoading ? (
        <div className="min-h-screen bg-[#0B0F0E] text-[#F3F7F5] relative flex flex-col items-center justify-center space-y-4">
          <ContextualBackdrop />
          <div className="relative z-10 flex flex-col items-center space-y-3 glass-card px-8 py-7 rounded-3xl">
            <Loader2 className="w-10 h-10 theme-accent-text animate-spin" />
            <h2 className="text-lg font-bold tracking-tight">Initializing NutriForge...</h2>
            <p className="text-xs text-[#D5E2DC]">
              Verifying encrypted JWT session & loading isolated workspace
            </p>
          </div>
        </div>
      ) : sessionError && !isAuthenticated ? (
        <div className="min-h-screen bg-[#0B0F0E] text-[#F3F7F5] relative flex flex-col items-center justify-center p-4">
          <ContextualBackdrop />
          <div className="relative z-10 max-w-md w-full glass-card rounded-3xl p-7 text-center space-y-4">
            <h2 className="text-xl font-extrabold text-[#F3F7F5]">Reconnecting Session</h2>
            <p className="text-xs text-[#D5E2DC] leading-relaxed">{sessionError}</p>
            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={retrySessionBootstrap}
                className="px-5 py-2.5 rounded-2xl theme-accent-bg font-extrabold text-xs"
              >
                Retry Connection
              </button>
              <button
                type="button"
                onClick={logout}
                className="px-4 py-2.5 rounded-2xl glass-subcard text-xs font-bold text-[#D5E2DC] hover:text-white"
              >
                Sign Out
              </button>
            </div>
          </div>
        </div>
      ) : !isAuthenticated ? (
        <div className="min-h-screen bg-[#0B0F0E] text-[#F3F7F5] relative flex flex-col">
          <ContextualBackdrop />
          <AuthViews />
        </div>
      ) : (
        <div className="min-h-screen bg-[#0B0F0E] text-[#F3F7F5] relative flex flex-col font-sans">
          <ContextualBackdrop />

          <Header
            activeView={activeView}
            setActiveView={setActiveView}
            profile={profile}
            sufficiency={planData?.sufficiency}
            minimumGap={planData?.minimum_gap}
          />

          {backendError && (
            <div className="relative z-20 bg-rose-950/85 backdrop-blur-md border-b border-rose-400/35 px-4 py-3 text-center text-xs text-rose-200 flex items-center justify-between gap-3 animate-fade-in">
              <div className="flex-1 text-center font-medium">⚠️ {backendError}</div>
              <button
                type="button"
                onClick={() => setBackendError(null)}
                className="text-rose-300 hover:text-white font-black text-sm px-2 cursor-pointer"
              >
                ✕
              </button>
            </div>
          )}

          <main className="relative z-10 flex-1 pb-16">
            {activeView === 'wizard' && (
              <OnboardingWizard
                profile={profile}
                setProfile={setProfile}
                pantry={pantry}
                setPantry={setPantry}
                foods={foods}
                onGeneratePlan={handleGeneratePlan}
                isGenerating={isGenerating}
                onStepChange={setWizardStep}
              />
            )}

            {activeView === 'dashboard' && planData && (
              <DashboardView
                biometrics={planData.biometrics}
                planSummary={planData.meal_plan?.[0]?.summary}
                goal={profile.goal}
                onNavigateToMeals={() => setActiveView('meals')}
              />
            )}

            {activeView === 'dashboard' && !planData && (
              <div className="max-w-2xl mx-auto py-16 px-4 text-center">
                <div className="glass-card rounded-3xl p-8 space-y-4">
                  <h2 className="text-xl font-extrabold text-[#F3F7F5]">Complete Your Setup</h2>
                  <p className="text-xs text-[#D5E2DC]">
                    Finish setting up your biometrics and pantry inventory to generate your deterministic plan.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveView('wizard')}
                    className="px-6 py-3 rounded-2xl theme-accent-bg font-extrabold text-xs"
                  >
                    Open Biometrics & Pantry Setup
                  </button>
                </div>
              </div>
            )}

            {activeView === 'meals' && planData && (
              <MealPlanView
                mealPlan={Array.isArray(planData.meal_plan) ? planData.meal_plan : []}
                setMealPlan={(updated) =>
                  setPlanData((prev) => {
                    if (!prev) return prev;
                    const currentMeals = Array.isArray(prev.meal_plan) ? prev.meal_plan : [];
                    const nextMeals =
                      typeof updated === 'function' ? updated(currentMeals) : updated;
                    return {
                      ...prev,
                      meal_plan: Array.isArray(nextMeals) ? nextMeals : currentMeals,
                    };
                  })
                }
                sufficiency={planData.sufficiency}
                minimumGap={planData.minimum_gap}
                extraBudget={planData.extra_budget}
                onExtraBudgetChange={handleExtraBudgetChange}
                onRefreshPlan={handleRefreshPlan}
                targetCalories={planData.biometrics?.target_calories || 2000}
                targetProtein={planData.biometrics?.protein_target_g || 100}
                foods={foods}
              />
            )}

            {activeView === 'meals' && !planData && (
              <div className="max-w-2xl mx-auto py-16 px-4 text-center">
                <div className="glass-card rounded-3xl p-8 space-y-4">
                  <h2 className="text-xl font-extrabold text-[#F3F7F5]">No Meal Plan Yet</h2>
                  <p className="text-xs text-[#D5E2DC]">
                    Generate your deterministic meal timetable from your pantry stock first.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveView('wizard')}
                    className="px-6 py-3 rounded-2xl theme-accent-bg font-extrabold text-xs"
                  >
                    Go to Setup Wizard
                  </button>
                </div>
              </div>
            )}

            {activeView === 'workouts' && planData && (
              <WorkoutView
                workoutPlan={planData.workout_plan}
                setWorkoutPlan={(updated) =>
                  setPlanData((prev) => {
                    if (!prev) return prev;
                    const nextWorkout =
                      typeof updated === 'function' ? updated(prev.workout_plan) : updated;
                    return { ...prev, workout_plan: nextWorkout };
                  })
                }
                profile={profile}
                setProfile={setProfile}
                pantry={pantry}
                extraBudget={planData.extra_budget}
              />
            )}

            {activeView === 'workouts' && !planData && (
              <div className="max-w-2xl mx-auto py-16 px-4 text-center">
                <div className="glass-card rounded-3xl p-8 space-y-4">
                  <h2 className="text-xl font-extrabold text-[#F3F7F5]">No Workout Plan Yet</h2>
                  <p className="text-xs text-[#D5E2DC]">
                    Complete Step 3 in the setup wizard to generate your Gym or Home split.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveView('wizard')}
                    className="px-6 py-3 rounded-2xl theme-accent-bg font-extrabold text-xs"
                  >
                    Go to Setup Wizard
                  </button>
                </div>
              </div>
            )}
          </main>

          <footer className="relative z-10 theme-header py-5 text-center text-xs text-[#D5E2DC]">
            <div className="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-2">
              <span>⚡ NutriForge — Isolated Multi-User Pantry, Budget-Gap & Physique Planner</span>
              <span>Zero AI Hallucinations • 100% Mathematical Rigor (4P + 4C + 9F == kcal)</span>
            </div>
          </footer>
        </div>
      )}
    </PhotoThemeProvider>
  );
}

class AppErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected UI error occurred.',
    };
  }

  componentDidCatch(error, info) {
    console.error('NutriForge UI ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0B0F0E] text-[#F3F7F5] flex items-center justify-center p-4">
          <div className="max-w-md w-full glass-card rounded-3xl p-7 text-center space-y-4">
            <h2 className="text-xl font-extrabold text-[#F3F7F5]">Something went wrong</h2>
            <p className="text-xs text-[#D5E2DC] leading-relaxed">
              {this.state.errorMessage}
            </p>
            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, errorMessage: '' })}
                className="px-5 py-2.5 rounded-2xl theme-accent-bg font-extrabold text-xs"
              >
                Recover View
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2.5 rounded-2xl glass-subcard text-xs font-bold text-[#D5E2DC] hover:text-white"
              >
                Reload Page
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <AppErrorBoundary>
      <AuthProvider>
        <AuthenticatedWorkspace />
      </AuthProvider>
    </AppErrorBoundary>
  );
}
