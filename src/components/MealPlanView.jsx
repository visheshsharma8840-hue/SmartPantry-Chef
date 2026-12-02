import React, { useState, useEffect } from 'react';
import {
  ChevronDown,
  ChevronUp,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  ChefHat,
  Clock,
  Flame,
  Edit2,
  ExternalLink,
  Play,
  BookOpen,
} from 'lucide-react';
import {
  swapDish,
  fetchPriceStatus,
  triggerPriceSync,
  setPriceOverride,
  deletePriceOverride,
} from '../services/api';

export default function MealPlanView({
  mealPlan,
  setMealPlan,
  sufficiency,
  minimumGap,
  extraBudget,
  onExtraBudgetChange,
  onRefreshPlan,
  targetCalories,
  targetProtein,
  foods,
}) {
  const [selectedDayIndex, setSelectedDayIndex] = useState(1);
  const [expandedRecipeId, setExpandedRecipeId] = useState(null);
  const [activeSwapSlot, setActiveSwapSlot] = useState(null);
  const [cookedMeals, setCookedMeals] = useState({});
  const [sliderVal, setSliderVal] = useState(extraBudget?.extra_budget_inr || 0);

  const [priceStatus, setPriceStatus] = useState(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [editingFoodId, setEditingFoodId] = useState(null);
  const [editPriceInput, setEditPriceInput] = useState('');
  const [actionError, setActionError] = useState(null);
  const [updatingSlot, setUpdatingSlot] = useState(null);

  useEffect(() => {
    loadPriceStatus();
  }, []);

  useEffect(() => {
    setSliderVal(extraBudget?.extra_budget_inr || 0);
  }, [extraBudget?.extra_budget_inr]);

  const loadPriceStatus = async () => {
    try {
      const data = await fetchPriceStatus();
      setPriceStatus(data);
    } catch (err) {
      console.error('Failed to load price status:', err);
    }
  };

  const handleManualSync = async () => {
    setIsSyncing(true);
    try {
      await triggerPriceSync();
      await loadPriceStatus();
      if (onRefreshPlan) await onRefreshPlan();
    } catch (err) {
      console.error('Sync failed:', err);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleStartEdit = (foodId, currentPrice) => {
    setEditingFoodId(foodId);
    setEditPriceInput(currentPrice.toString());
  };

  const handleSaveOverride = async (foodId) => {
    const parsed = parseFloat(editPriceInput);
    if (isNaN(parsed) || parsed <= 0) return;
    try {
      await setPriceOverride(foodId, parsed);
      setEditingFoodId(null);
      await loadPriceStatus();
      if (onRefreshPlan) await onRefreshPlan();
    } catch (err) {
      console.error('Failed to override price:', err);
    }
  };

  const handleResetOverride = async (foodId) => {
    try {
      await deletePriceOverride(foodId);
      if (editingFoodId === foodId) setEditingFoodId(null);
      await loadPriceStatus();
      if (onRefreshPlan) await onRefreshPlan();
    } catch (err) {
      console.error('Failed to reset price:', err);
    }
  };

  const safeMealPlan = Array.isArray(mealPlan) ? mealPlan : [];
  const safeFoods = Array.isArray(foods) ? foods : [];

  if (safeMealPlan.length === 0) {
    return (
      <div className="relative z-10 max-w-5xl mx-auto py-16 text-center text-[#D5E2DC]">
        <p>No meal plan generated yet. Complete the onboarding wizard first.</p>
      </div>
    );
  }

  const currentDay = safeMealPlan.find((d) => d.day_index === selectedDayIndex) || safeMealPlan[0];
  const dayMeals = Array.isArray(currentDay?.meals) ? currentDay.meals : [];
  const isSufficient = sufficiency?.is_sufficient;
  const shortfalls = sufficiency?.shortfalls || {};
  const minGapCost = minimumGap?.min_gap_cost_inr || 0;
  const minShoppingList = Array.isArray(minimumGap?.itemized_shopping_list) ? minimumGap.itemized_shopping_list : [];
  const extraShoppingList = Array.isArray(extraBudget?.extra_shopping_list) ? extraBudget.extra_shopping_list : [];
  const unlockedDishes = Array.isArray(extraBudget?.unlocked_dishes) ? extraBudget.unlocked_dishes : [];

  const handleSliderCommit = (val) => {
    setSliderVal(val);
    if (onExtraBudgetChange) onExtraBudgetChange(val);
  };

  const handleSwapSelect = async (newDishId, slot) => {
    if (!newDishId || updatingSlot) return;
    setActionError(null);
    setUpdatingSlot(slot);
    try {
      const res = await swapDish({
        day_index: currentDay?.day_index ?? selectedDayIndex,
        slot: slot,
        new_dish_id: newDishId,
        serving_multiplier: 1.0,
        day_meals: dayMeals,
        target_calories: Math.round(Number(targetCalories) || 2000),
        target_protein: Number(targetProtein) || 100,
      });

      if (!res || !Array.isArray(res.meals) || !res.summary) {
        throw new Error('Unexpected response while swapping dish.');
      }

      setMealPlan((prev) => {
        const list = Array.isArray(prev) ? prev : safeMealPlan;
        return list.map((d) =>
          d.day_index === (currentDay?.day_index ?? selectedDayIndex)
            ? { ...d, meals: res.meals, summary: res.summary }
            : d
        );
      });
      setActiveSwapSlot(null);
    } catch (err) {
      console.error(err);
      setActionError(err?.message || 'Could not swap dish right now. Please try again.');
    } finally {
      setUpdatingSlot(null);
    }
  };

  const handleMultiplierChange = async (meal, mult) => {
    if (!meal?.dish_id || updatingSlot) return;
    setActionError(null);
    setUpdatingSlot(meal.slot);
    try {
      const res = await swapDish({
        day_index: currentDay?.day_index ?? selectedDayIndex,
        slot: meal.slot,
        new_dish_id: meal.dish_id,
        serving_multiplier: mult,
        day_meals: dayMeals,
        target_calories: Math.round(Number(targetCalories) || 2000),
        target_protein: Number(targetProtein) || 100,
      });

      if (!res || !Array.isArray(res.meals) || !res.summary) {
        throw new Error('Unexpected response while scaling serving size.');
      }

      setMealPlan((prev) => {
        const list = Array.isArray(prev) ? prev : safeMealPlan;
        return list.map((d) =>
          d.day_index === (currentDay?.day_index ?? selectedDayIndex)
            ? { ...d, meals: res.meals, summary: res.summary }
            : d
        );
      });
    } catch (err) {
      console.error(err);
      setActionError(err?.message || 'Could not scale portion right now. Please try again.');
    } finally {
      setUpdatingSlot(null);
    }
  };

  const toggleCooked = (mealId) => {
    setCookedMeals((prev) => ({
      ...prev,
      [mealId]: !prev[mealId],
    }));
  };

  return (
    <div className="relative z-10 max-w-7xl mx-auto py-8 px-4 sm:px-6 space-y-8 animate-fade-in">
      {isSufficient ? (
        <div className="glass-card rounded-3xl p-6 sm:p-7 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl theme-accent-bg flex items-center justify-center font-bold text-xl">
              ✓
            </div>
            <div>
              <h3 className="text-lg font-black text-[#F3F7F5]">
                Your Pantry Has Enough Resources (₹0 Extra Required)
              </h3>
              <p className="text-xs sm:text-sm text-[#D5E2DC] mt-0.5">
                All 5 sufficiency gates passed. Every meal in this 7-day schedule uses strictly ingredients from your current kitchen stock.
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="glass-card rounded-3xl p-6 sm:p-8 space-y-6">
          {/* Live Market Price Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 glass-subcard rounded-2xl">
            <div className="flex flex-wrap items-center gap-2.5">
              {priceStatus?.mode === 'live_synced' ? (
                <span className="flex items-center gap-1.5 px-3 py-1 rounded-full theme-accent-badge text-xs font-semibold">
                  <span className="w-2 h-2 rounded-full theme-accent-bg animate-pulse"></span>
                  Live AGMARKNET Prices ({priceStatus.live_item_count} Items Synced)
                </span>
              ) : priceStatus?.mode === 'stale' ? (
                <span className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-orange-500/15 text-orange-300 border border-orange-400/30 text-xs font-semibold">
                  <span className="w-2 h-2 rounded-full bg-orange-400"></span>
                  Market Prices Stale (&gt;24h)
                </span>
              ) : (
                <span className="flex items-center gap-1.5 px-3 py-1 rounded-full theme-accent-badge text-xs font-semibold">
                  <span className="w-2 h-2 rounded-full theme-accent-bg"></span>
                  Baseline Food Catalog Prices
                </span>
              )}

              {priceStatus?.last_synced_at && (
                <span className="text-[11px] text-[#D5E2DC]">
                  Synced:{' '}
                  {new Date(priceStatus.last_synced_at).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}{' '}
                  ({priceStatus.state})
                </span>
              )}
              {priceStatus?.overrides_count > 0 && (
                <span className="px-2 py-0.5 rounded-full theme-accent-badge text-[10px] font-bold">
                  {priceStatus.overrides_count} User Override
                  {priceStatus.overrides_count > 1 ? 's' : ''} Active
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={handleManualSync}
              disabled={isSyncing}
              className="px-3.5 py-1.5 rounded-xl glass-subcard hover:border-white/25 text-[#F3F7F5] text-xs font-semibold flex items-center gap-1.5 transition-all disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${
                  isSyncing ? 'animate-spin theme-accent-text' : 'text-[#D5E2DC]'
                }`}
              />
              <span>{isSyncing ? 'Syncing...' : 'Sync Market Prices'}</span>
            </button>
          </div>

          {/* Step 1: Minimum Mandatory Investment */}
          <div className="space-y-4 border-b border-white/15 pb-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <span className="p-2.5 rounded-xl theme-accent-badge">
                  <AlertTriangle className="w-5 h-5" />
                </span>
                <div>
                  <h3 className="text-lg font-black text-[#F3F7F5]">
                    Pantry Deficit & Minimum Mandatory Investment
                  </h3>
                  <p className="text-xs text-[#D5E2DC]">
                    Your kitchen stock lacks key gates for your target build.
                  </p>
                </div>
              </div>

              <div className="text-right">
                <span className="text-xs text-[#D5E2DC]">Minimum Weekly Cart:</span>
                <div className="text-2xl font-black theme-accent-text font-mono-num">
                  ₹{minGapCost} <span className="text-xs font-normal text-[#D5E2DC]">/ week</span>
                </div>
                {minimumGap?.estimated_range_min !== undefined && (
                  <div className="text-[11px] text-[#D5E2DC] font-mono-num font-medium">
                    Est. Range: ₹{minimumGap.estimated_range_min} – ₹{minimumGap.estimated_range_max}
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-[#D5E2DC] font-semibold">Weekly Resource Gaps:</span>
              {shortfalls.missing_protein_g > 0 && (
                <span className="px-2.5 py-1 rounded-lg bg-rose-950/65 text-rose-300 border border-rose-400/35 font-mono-num font-bold">
                  Short by {shortfalls.missing_protein_g}g Protein
                </span>
              )}
              {shortfalls.missing_calories > 0 && (
                <span className="px-2.5 py-1 rounded-lg theme-accent-badge font-mono-num font-bold">
                  Short by {shortfalls.missing_calories} kcal
                </span>
              )}
              {shortfalls.missing_veg_g > 0 && (
                <span className="px-2.5 py-1 rounded-lg bg-emerald-950/65 text-emerald-300 border border-emerald-400/35 font-mono-num font-bold">
                  Short by {shortfalls.missing_veg_g}g Veggies
                </span>
              )}
              {shortfalls.missing_fruit_servings > 0 && (
                <span className="px-2.5 py-1 rounded-lg theme-accent-badge font-mono-num font-bold">
                  Short by {shortfalls.missing_fruit_servings} Fruit Servings
                </span>
              )}
            </div>

            {minShoppingList.length > 0 && (
              <div className="space-y-2.5 pt-2">
                <span className="text-xs font-bold uppercase tracking-wider text-[#D5E2DC]">
                  Minimum Gap Shopping List ({minShoppingList.length} items)
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {minShoppingList.map((item) => {
                    const isEditing = editingFoodId === item.food_id;
                    const unitLabel =
                      item.unit === 'piece' ? 'pc' : item.unit === 'ml' ? '100ml' : '100g';
                    return (
                      <div
                        key={item.food_id}
                        className="p-3.5 glass-subcard rounded-2xl space-y-2 text-xs hover:border-white/25"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-bold text-[#F3F7F5] flex items-center gap-1.5 flex-wrap">
                              <span>{item.name}</span>
                              {item.price_source === 'custom' ? (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold theme-accent-badge">
                                  Custom Local
                                </span>
                              ) : item.price_source === 'agmarknet_daily' ? (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                                  Live AGMARKNET
                                </span>
                              ) : (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-white/5 text-[#D5E2DC] border border-white/10">
                                  Baseline
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-[#D5E2DC] font-mono-num mt-0.5">
                              {item.quantity} {item.unit}
                            </div>
                          </div>
                          <span className="theme-accent-text font-bold font-mono-num text-sm">
                            ₹{item.line_cost_inr}
                          </span>
                        </div>

                        {isEditing ? (
                          <div className="flex items-center gap-1 pt-1.5 border-t border-white/10">
                            <span className="text-[11px] text-[#D5E2DC] font-mono-num">₹</span>
                            <input
                              type="number"
                              step="0.5"
                              min="0.1"
                              value={editPriceInput}
                              onChange={(e) => setEditPriceInput(e.target.value)}
                              className="w-16 px-1.5 py-0.5 rounded theme-input text-xs font-mono-num"
                              autoFocus
                            />
                            <span className="text-[10px] text-[#D5E2DC]">/{unitLabel}</span>
                            <button
                              type="button"
                              onClick={() => handleSaveOverride(item.food_id)}
                              className="px-2 py-0.5 rounded theme-accent-bg text-[10px] font-bold ml-auto"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingFoodId(null)}
                              className="px-1 text-[10px] text-[#D5E2DC] hover:text-[#F3F7F5]"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between pt-1.5 border-t border-white/10 text-[11px]">
                            <div className="flex items-center gap-1 text-[#D5E2DC] font-mono-num">
                              <span>
                                ₹{item.unit_price_inr}/{unitLabel}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleStartEdit(item.food_id, item.unit_price_inr)}
                                className="p-0.5 hover:theme-accent-text text-[#D5E2DC] transition-colors"
                                title="Edit local retail price"
                              >
                                <Edit2 className="w-3 h-3" />
                              </button>
                              {item.price_source === 'custom' && (
                                <button
                                  type="button"
                                  onClick={() => handleResetOverride(item.food_id)}
                                  className="text-[10px] text-rose-400 hover:text-rose-300 underline ml-1"
                                >
                                  Reset
                                </button>
                              )}
                            </div>

                            <a
                              href={`https://www.google.com/search?q=buy+${encodeURIComponent(
                                item.name
                              )}+price+india`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="theme-accent-text hover:underline flex items-center gap-0.5 text-[10px]"
                            >
                              <span>Check Live</span>
                              <ExternalLink className="w-2.5 h-2.5" />
                            </a>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Step 2: Extra Investment Variety */}
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-bold uppercase tracking-wider text-[#F3F7F5] flex items-center gap-2">
                  <Sparkles className="w-4 h-4 theme-accent-text" /> Want More Dish Variety & Tastier Options?
                </h4>
                <p className="text-xs text-[#D5E2DC]">
                  Invest more above ₹{minGapCost} this week to unlock paneer, chicken breast, oats, or yogurt recipes.
                </p>
              </div>

              <div className="text-right">
                <span className="text-xs text-[#D5E2DC]">Extra Budget Added:</span>
                <div className="text-xl font-bold theme-accent-text font-mono-num">
                  +₹{sliderVal}
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex flex-wrap gap-2">
                {[
                  { label: '+₹0 [Strict Minimum]', val: 0 },
                  { label: '+₹250', val: 250 },
                  { label: '+₹500', val: 500 },
                  { label: '+₹1000', val: 1000 },
                ].map((b) => (
                  <button
                    key={b.val}
                    type="button"
                    onClick={() => handleSliderCommit(b.val)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all border ${
                      sliderVal === b.val
                        ? 'theme-accent-bg border-transparent'
                        : 'glass-subcard text-[#D5E2DC] hover:text-[#F3F7F5]'
                    }`}
                  >
                    {b.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-4">
                <input
                  type="range"
                  min="0"
                  max="1500"
                  step="50"
                  value={sliderVal}
                  onChange={(e) => setSliderVal(parseFloat(e.target.value) || 0)}
                  onMouseUp={() => handleSliderCommit(sliderVal)}
                  onTouchEnd={() => handleSliderCommit(sliderVal)}
                  className="w-full cursor-pointer h-2 bg-white/15 rounded-lg"
                  style={{ accentColor: 'var(--theme-accent-hex)' }}
                />
                <span className="text-xs font-mono-num text-[#D5E2DC] w-16 text-right">
                  ₹{sliderVal}
                </span>
              </div>
            </div>

            {unlockedDishes.length > 0 && (
              <div className="p-4 theme-accent-badge rounded-3xl space-y-3">
                <div className="text-xs font-bold flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4" />
                  <span>
                    {unlockedDishes.length} Additional Dishes Unlocked from Your Extra Budget:
                  </span>
                </div>
                <div className="flex flex-wrap gap-2.5">
                  {unlockedDishes.map((d) => {
                    const videoUrl =
                      d.video_recipe_url ||
                      `https://www.youtube.com/results?search_query=${encodeURIComponent(
                        d.name
                      )}+healthy+recipe`;
                    const webUrl =
                      d.web_recipe_url ||
                      `https://www.google.com/search?q=${encodeURIComponent(
                        d.name
                      )}+easy+step+by+step+recipe`;
                    return (
                      <div
                        key={d.dish_id || d.id}
                        className="px-3.5 py-2 rounded-2xl glass-subcard text-xs font-semibold text-[#F3F7F5] flex items-center gap-2.5"
                      >
                        <span>
                          ✨ <strong className="text-[#F3F7F5]">{d.name}</strong>{' '}
                          <span className="text-[#D5E2DC] text-[10px]">({d.slot})</span>
                        </span>
                        <div className="flex items-center gap-2 border-l border-white/15 pl-2.5">
                          <a
                            href={videoUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="text-rose-300 hover:text-rose-200 font-bold text-[11px] flex items-center gap-1 hover:underline"
                          >
                            <Play className="w-2.5 h-2.5 fill-current" />
                            <span>Recipe ↗</span>
                          </a>
                          <span className="text-white/20">·</span>
                          <a
                            href={webUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="theme-accent-text font-bold text-[11px] flex items-center gap-1 hover:underline"
                          >
                            <BookOpen className="w-2.5 h-2.5" />
                            <span>Read ↗</span>
                          </a>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {extraShoppingList.length > 0 && (
              <div className="space-y-2 pt-1">
                <span className="text-xs font-bold uppercase tracking-wider text-[#D5E2DC]">
                  Upgraded Shopping List Additions ({extraShoppingList.length} items):
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {extraShoppingList.map((item) => (
                    <div
                      key={item.food_id}
                      className="p-2.5 glass-subcard rounded-xl flex items-center justify-between text-xs"
                    >
                      <div>
                        <div className="font-bold text-[#F3F7F5]">{item.name}</div>
                        <div className="text-[10px] text-[#D5E2DC]">
                          {item.quantity} {item.unit}
                        </div>
                      </div>
                      <span className="theme-accent-text font-bold font-mono-num">
                        +₹{item.line_cost_inr}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 7-DAY MEAL TIMETABLE */}
      <div className="space-y-6">
        {actionError && (
          <div className="p-3.5 rounded-2xl bg-rose-950/80 border border-rose-400/40 text-rose-200 text-xs flex items-center justify-between gap-3">
            <span>⚠️ {actionError}</span>
            <button
              type="button"
              onClick={() => setActionError(null)}
              className="font-bold text-rose-300 hover:text-white px-2"
            >
              ✕
            </button>
          </div>
        )}

        <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none">
          {safeMealPlan.map((d) => {
            const isSelected = d.day_index === (currentDay?.day_index ?? selectedDayIndex);
            return (
              <button
                type="button"
                key={d.day_index}
                onClick={() => setSelectedDayIndex(d.day_index)}
                className={`px-4 py-3 rounded-2xl text-xs font-bold transition-all whitespace-nowrap flex flex-col items-center min-w-[105px] ${
                  isSelected
                    ? 'theme-accent-bg'
                    : 'glass-card text-[#D5E2DC] hover:text-[#F3F7F5]'
                }`}
              >
                <span>{d.day_name}</span>
                <span className="text-[10px] font-mono-num mt-0.5 opacity-90">
                  {d.summary?.calories} kcal
                </span>
              </button>
            );
          })}
        </div>

        <div className="glass-card rounded-3xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider theme-accent-text">
              Active Schedule
            </span>
            <h3 className="text-xl sm:text-2xl font-black text-[#F3F7F5]">
              {currentDay.day_name}
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs font-mono-num glass-subcard px-4 py-2.5 rounded-2xl">
            <div>
              <span className="text-[#D5E2DC]">Total: </span>
              <strong className="text-[#F3F7F5] font-bold">
                {currentDay.summary?.calories} kcal
              </strong>
            </div>
            <div className="h-4 w-px bg-white/15"></div>
            <div>
              <span className="text-[#D5E2DC]">P: </span>
              <strong className="theme-accent-text font-bold">
                {currentDay.summary?.protein_g}g
              </strong>
            </div>
            <div className="h-4 w-px bg-white/15"></div>
            <div>
              <span className="text-[#D5E2DC]">C: </span>
              <strong className="theme-accent-text font-bold">{currentDay.summary?.carbs_g}g</strong>
            </div>
            <div className="h-4 w-px bg-white/15"></div>
            <div>
              <span className="text-[#D5E2DC]">F: </span>
              <strong className="theme-accent-text font-bold">{currentDay.summary?.fats_g}g</strong>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {dayMeals.map((meal) => {
            const isCooked = !!cookedMeals[meal.meal_id];
            const isRecipeOpen = expandedRecipeId === meal.meal_id;
            const isSwapOpen = activeSwapSlot === meal.slot;
            const videoUrl =
              meal.video_recipe_url ||
              `https://www.youtube.com/results?search_query=${encodeURIComponent(
                meal.name
              )}+healthy+recipe`;
            const webUrl =
              meal.web_recipe_url ||
              `https://www.google.com/search?q=${encodeURIComponent(
                meal.name
              )}+easy+step+by+step+recipe`;

            return (
              <div
                key={meal.meal_id}
                className={`glass-card rounded-3xl transition-all overflow-hidden flex flex-col justify-between hover:-translate-y-0.5 ${
                  isCooked ? 'theme-accent-ring opacity-85' : ''
                }`}
              >
                <div>
                  <div className="p-5 border-b border-white/15 flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="px-2.5 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-wider theme-accent-badge">
                          {meal.slot}
                        </span>
                        <span className="text-xs text-[#D5E2DC] flex items-center gap-1 font-medium">
                          <Clock className="w-3.5 h-3.5 text-[#D5E2DC]" /> {meal.prep_time_mins} mins
                        </span>
                      </div>
                      <h4 className="text-base font-bold text-[#F3F7F5] pt-1">{meal.name}</h4>
                    </div>

                    <div className="flex items-center gap-1 glass-subcard p-1 rounded-xl">
                      {[0.75, 1.0, 1.25, 1.5].map((m) => (
                        <button
                          key={m}
                          type="button"
                          disabled={updatingSlot === meal.slot}
                          onClick={() => handleMultiplierChange(meal, m)}
                          className={`px-2 py-0.5 rounded-lg text-[10px] font-bold font-mono-num transition-all disabled:opacity-50 ${
                            Number(meal.serving_multiplier || 1.0) === m
                              ? 'theme-accent-bg'
                              : 'text-[#D5E2DC] hover:text-[#F3F7F5]'
                          }`}
                        >
                          {m}x
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="px-5 py-2.5 bg-black/25 border-b border-white/10 flex items-center justify-between text-xs font-mono-num">
                    <span className="font-bold theme-accent-text flex items-center gap-1">
                      <Flame className="w-3.5 h-3.5" /> {meal.calories} kcal
                    </span>
                    <div className="flex items-center gap-2 text-[11px] text-[#F3F7F5]">
                      <span className="font-bold">P: {meal.protein_g}g</span>
                      <span className="font-bold">C: {meal.carbs_g}g</span>
                      <span className="font-bold">F: {meal.fats_g}g</span>
                    </div>
                  </div>

                  <div className="p-5 space-y-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#D5E2DC]">
                      Exact Measured Ingredients:
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {(meal.ingredients || []).map((ing) => {
                        const food = safeFoods.find((f) => f.id === ing.food_id);
                        const scaledAmt =
                          Math.round((Number(ing.amount) || 0) * (Number(meal.serving_multiplier) || 1.0) * 10) / 10;
                        const unit = food?.unit || 'g';
                        return (
                          <span
                            key={ing.food_id}
                            className="px-2.5 py-1 rounded-lg glass-subcard text-xs font-medium text-[#D5E2DC]"
                          >
                            {food?.name || ing.food_id}:{' '}
                            <strong className="text-[#F3F7F5] font-mono-num">
                              {scaledAmt}
                              {unit}
                            </strong>
                          </span>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="border-t border-white/15 bg-black/25">
                  <div className="px-5 py-2.5 bg-black/30 border-b border-white/10 flex items-center justify-between gap-2 text-xs">
                    <span className="text-[11px] font-bold text-[#D5E2DC] uppercase tracking-wider">
                      Recipes:
                    </span>
                    <div className="flex items-center gap-2">
                      <a
                        href={videoUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/35 text-rose-200 hover:text-white font-bold text-[11px] flex items-center gap-1.5 transition-all"
                      >
                        <Play className="w-3 h-3 fill-rose-300 text-rose-300" />
                        <span>Watch Recipe ↗</span>
                      </a>
                      <a
                        href={webUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="px-2.5 py-1 rounded-lg theme-accent-badge font-bold text-[11px] flex items-center gap-1.5 transition-all"
                      >
                        <BookOpen className="w-3 h-3" />
                        <span>Read Recipe ↗</span>
                      </a>
                    </div>
                  </div>

                  <div className="p-3 px-5 flex items-center justify-between text-xs">
                    <button
                      type="button"
                      onClick={() => setActiveSwapSlot(isSwapOpen ? null : meal.slot)}
                      className="theme-accent-text hover:underline font-bold flex items-center gap-1"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Swap Dish</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setExpandedRecipeId(isRecipeOpen ? null : meal.meal_id)}
                      className="text-[#F3F7F5] hover:theme-accent-text font-semibold flex items-center gap-1"
                    >
                      <ChefHat className="w-3.5 h-3.5 theme-accent-text" />
                      <span>{isRecipeOpen ? 'Hide Recipe' : 'View Recipe'}</span>
                      {isRecipeOpen ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => toggleCooked(meal.meal_id)}
                      className={`flex items-center gap-1 font-bold ${
                        isCooked ? 'theme-accent-text' : 'text-[#D5E2DC] hover:text-[#F3F7F5]'
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{isCooked ? 'Cooked' : 'Mark Cooked'}</span>
                    </button>
                  </div>

                  {isSwapOpen && (
                    <div className="p-4 bg-black/45 border-t border-white/15 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-[#D5E2DC]">
                          Alternative Cookable Dishes:
                        </span>
                        <span className="text-[10px] text-[#D5E2DC]">Preview recipe before swapping</span>
                      </div>
                      {meal.swap_options && meal.swap_options.length > 0 ? (
                        <div className="space-y-2">
                          {meal.swap_options.map((alt, altIdx) => {
                            const altId = typeof alt === 'string' ? alt : alt?.id || `alt-${altIdx}`;
                            const altName =
                              typeof alt === 'string'
                                ? alt.replace(/_/g, ' ')
                                : alt?.name || String(alt?.id || 'Dish').replace(/_/g, ' ');
                            const altVideoUrl =
                              typeof alt === 'object' && alt.video_recipe_url
                                ? alt.video_recipe_url
                                : `https://www.youtube.com/results?search_query=${encodeURIComponent(
                                    altName
                                  )}+healthy+recipe`;
                            const altWebUrl =
                              typeof alt === 'object' && alt.web_recipe_url
                                ? alt.web_recipe_url
                                : `https://www.google.com/search?q=${encodeURIComponent(
                                    altName
                                  )}+easy+step+by+step+recipe`;

                            return (
                              <div
                                key={altId}
                                className="p-3 rounded-2xl glass-subcard flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                              >
                                <div className="min-w-0">
                                  <div className="font-bold text-[#F3F7F5] text-xs truncate capitalize">
                                    {altName}
                                  </div>
                                  <div className="flex items-center gap-2 mt-1">
                                    <a
                                      href={altVideoUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={(e) => e.stopPropagation()}
                                      className="text-rose-300 hover:text-rose-200 text-[11px] font-semibold flex items-center gap-1 hover:underline"
                                    >
                                      <Play className="w-2.5 h-2.5 fill-current" />
                                      <span>Watch Recipe ↗</span>
                                    </a>
                                    <span className="text-white/20">·</span>
                                    <a
                                      href={altWebUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={(e) => e.stopPropagation()}
                                      className="theme-accent-text text-[11px] font-semibold flex items-center gap-1 hover:underline"
                                    >
                                      <BookOpen className="w-2.5 h-2.5" />
                                      <span>Read Recipe ↗</span>
                                    </a>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleSwapSelect(altId, meal.slot)}
                                  className="px-3.5 py-1.5 rounded-xl theme-accent-bg font-black text-xs flex items-center justify-center gap-1 self-end sm:self-center"
                                >
                                  <span>Swap Dish ↵</span>
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="text-xs text-[#D5E2DC]">
                          No alternate dishes available from current stock.
                        </p>
                      )}
                    </div>
                  )}

                  {isRecipeOpen && (
                    <div className="p-5 bg-black/50 border-t border-white/15 space-y-4">
                      <div className="p-3.5 rounded-2xl glass-subcard flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                        <div>
                          <div className="text-xs font-bold text-[#F3F7F5] flex items-center gap-1.5">
                            <ChefHat className="w-4 h-4 theme-accent-text" />
                            <span>Culinary Walkthrough & Video</span>
                          </div>
                          <p className="text-[11px] text-[#D5E2DC] mt-0.5">
                            Watch preparation tutorial or read detailed culinary guides
                          </p>
                        </div>
                        <div className="flex items-center gap-2 flex-shrink-0">
                          <a
                            href={videoUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs flex items-center gap-1.5"
                          >
                            <Play className="w-3.5 h-3.5 fill-white" />
                            <span>Watch on YouTube ↗</span>
                          </a>
                          <a
                            href={webUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="px-3.5 py-2 rounded-xl theme-accent-bg font-black text-xs flex items-center gap-1.5"
                          >
                            <BookOpen className="w-3.5 h-3.5" />
                            <span>Read Full Recipe ↗</span>
                          </a>
                        </div>
                      </div>

                      <span className="text-xs font-bold uppercase tracking-wider theme-accent-text">
                        Step-by-Step Cooking Instructions:
                      </span>
                      <ol className="space-y-2 text-xs text-[#D5E2DC]">
                        {(meal.recipe_steps || []).map((step, sIdx) => (
                          <li key={sIdx} className="flex items-start gap-2.5">
                            <span className="flex-shrink-0 w-4 h-4 rounded-full theme-accent-badge font-bold text-[10px] flex items-center justify-center mt-0.5">
                              {sIdx + 1}
                            </span>
                            <span className="leading-relaxed">{step}</span>
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
