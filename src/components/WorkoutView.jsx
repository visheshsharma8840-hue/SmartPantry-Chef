import React, { useState, useEffect } from 'react';
import { Dumbbell, ExternalLink, CheckSquare, Square, Clock } from 'lucide-react';
import {
  generateFullPlan,
  fetchWorkoutProgress,
  saveWorkoutProgress,
} from '../services/api';

export default function WorkoutView({
  workoutPlan,
  setWorkoutPlan,
  profile,
  setProfile,
  pantry,
  extraBudget,
}) {
  const [completedExercises, setCompletedExercises] = useState({});
  const [isSwitching, setIsSwitching] = useState(false);

  useEffect(() => {
    let mounted = true;
    fetchWorkoutProgress()
      .then((res) => {
        if (mounted && res?.completed) {
          setCompletedExercises(res.completed);
        }
      })
      .catch(() => null);
    return () => {
      mounted = false;
    };
  }, []);

  if (!workoutPlan || !Array.isArray(workoutPlan.schedule)) return null;

  const currentEnv = workoutPlan.environment || profile.workout_environment;

  const handleToggleEnvironment = async (newEnv) => {
    if (newEnv === currentEnv) return;
    setIsSwitching(true);
    try {
      const updatedProfile = { ...profile, workout_environment: newEnv };
      setProfile(updatedProfile);

      const res = await generateFullPlan({
        profile: updatedProfile,
        pantry: pantry,
        extra_budget_inr: extraBudget?.extra_budget_inr || 0,
      });
      if (res.workout_plan) {
        setWorkoutPlan(res.workout_plan);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setIsSwitching(false);
    }
  };

  const toggleExerciseCheck = async (exKey) => {
    const nextState = !completedExercises[exKey];
    setCompletedExercises((prev) => ({
      ...prev,
      [exKey]: nextState,
    }));
    try {
      await saveWorkoutProgress(exKey, nextState);
    } catch (err) {
      console.error('Failed to persist workout check:', err);
    }
  };

  return (
    <div className="relative z-10 max-w-7xl mx-auto py-8 px-4 sm:px-6 space-y-8 animate-fade-in">
      <div className="glass-card rounded-3xl p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider theme-accent-badge">
              {workoutPlan.days_per_week}-Day Split • {workoutPlan.experience_level}
            </span>
            <span className="text-xs text-[#D5E2DC] font-medium capitalize">
              Goal: {workoutPlan.goal?.replace('_', ' ')}
            </span>
          </div>
          <h2 className="text-2xl sm:text-3xl font-black text-[#F3F7F5]">
            {currentEnv === 'with_gym'
              ? 'Commercial Gym Hypertrophy Schedule'
              : 'Home Bodyweight & Calisthenics Schedule'}
          </h2>
          <p className="text-xs sm:text-sm text-[#D5E2DC] max-w-2xl">
            {currentEnv === 'with_gym'
              ? 'Tuned for barbell progressive overload, mechanical tension, and machine-stabilized isolation.'
              : 'Tuned for relative bodyweight strength, progressive push-up variations, and inverted rows with zero gym machines.'}
          </p>
        </div>

        <div className="flex items-center gap-2 glass-subcard p-1.5 rounded-2xl">
          <button
            type="button"
            disabled={isSwitching}
            onClick={() => handleToggleEnvironment('with_gym')}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
              currentEnv === 'with_gym'
                ? 'theme-accent-bg font-black'
                : 'text-[#D5E2DC] hover:text-[#F3F7F5]'
            }`}
          >
            <span>🏋️‍♂️ With Gym</span>
          </button>

          <button
            type="button"
            disabled={isSwitching}
            onClick={() => handleToggleEnvironment('without_gym')}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
              currentEnv === 'without_gym'
                ? 'theme-accent-bg font-black'
                : 'text-[#D5E2DC] hover:text-[#F3F7F5]'
            }`}
          >
            <span>🏠 Without Gym (Home)</span>
          </button>
        </div>
      </div>

      <div className="space-y-6">
        {workoutPlan.schedule.map((day) => (
          <div key={day.day_num} className="glass-card rounded-3xl p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-white/15 pb-3">
              <h3 className="text-lg font-black text-[#F3F7F5] flex items-center gap-2">
                <Dumbbell className="w-5 h-5 theme-accent-text" />
                <span>{day.day_name}</span>
              </h3>
              <span className="text-xs text-[#D5E2DC] font-medium">
                {(day.exercises || []).length} Exercises Scheduled
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(day.exercises || []).map((ex, exIdx) => {
                const exKey = `d${day.day_num}_e${exIdx}_${ex.id}`;
                const isCompleted = !!completedExercises[exKey];

                return (
                  <div
                    key={exKey}
                    className={`p-4 rounded-2xl border transition-all flex flex-col justify-between space-y-3 hover:-translate-y-0.5 ${
                      isCompleted
                        ? 'theme-accent-ring opacity-85'
                        : 'glass-subcard hover:border-white/25'
                    }`}
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1">
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider theme-accent-badge">
                            {ex.muscle_group}
                          </span>
                          <h4 className="text-sm font-bold text-[#F3F7F5] leading-snug pt-0.5">
                            {ex.name}
                          </h4>
                        </div>

                        <button
                          type="button"
                          onClick={() => toggleExerciseCheck(exKey)}
                          className="text-[#D5E2DC] hover:theme-accent-text transition-colors p-1"
                          aria-label={`Mark ${ex.name} completed`}
                        >
                          {isCompleted ? (
                            <CheckSquare className="w-5 h-5 theme-accent-text stroke-[2.5]" />
                          ) : (
                            <Square className="w-5 h-5" />
                          )}
                        </button>
                      </div>

                      <div className="flex items-center gap-2 text-xs font-mono-num">
                        <span className="px-2.5 py-1 rounded-lg glass-subcard text-[#F3F7F5] font-bold">
                          {ex.sets} sets × {ex.rep_range?.replace(/\s*\([^)]*\)/g, '') || ex.rep_range}
                        </span>
                        <span className="px-2.5 py-1 rounded-lg glass-subcard text-[#D5E2DC] flex items-center gap-1">
                          <Clock className="w-3 h-3 theme-accent-text" /> {ex.rest_seconds}s rest
                        </span>
                      </div>

                      <p className="text-xs text-[#D5E2DC] leading-relaxed pt-1">
                        <strong className="text-[#F3F7F5]">Cue: </strong>
                        {ex.progression_cue}
                      </p>
                    </div>

                    <div className="pt-2 border-t border-white/10 flex justify-end">
                      <a
                        href={ex.tutorial_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl theme-accent-badge text-xs font-bold transition-all"
                      >
                        <span>Watch Form Guide</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
