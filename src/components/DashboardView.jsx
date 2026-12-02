import React, { useState, useEffect, useMemo } from 'react';
import {
  Flame,
  Target,
  TrendingUp,
  Apple,
  Carrot,
  Scale,
  AlertCircle,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { logWeight, fetchWeightLogs, deleteWeightLog } from '../services/api';

export default function DashboardView({
  biometrics,
  planSummary,
  goal,
  onNavigateToMeals,
}) {
  const [weightLogs, setWeightLogs] = useState([]);
  const [newWeight, setNewWeight] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [stallAlert, setStallAlert] = useState(null);
  const [isLogging, setIsLogging] = useState(false);

  useEffect(() => {
    loadWeightLogs();
  }, []);

  const loadWeightLogs = async () => {
    try {
      const logs = await fetchWeightLogs();
      setWeightLogs(Array.isArray(logs) ? logs : []);
    } catch (err) {
      console.error('Failed to load weight check-ins:', err);
    }
  };

  const handleLogWeightSubmit = async (e) => {
    e.preventDefault();
    const w = parseFloat(newWeight);
    if (!w || w <= 0) return;

    setIsLogging(true);
    try {
      const cleanWeight = Math.round(w * 10) / 10;
      const res = await logWeight({ weight_kg: cleanWeight, notes: newNotes });
      setNewWeight('');
      setNewNotes('');
      if (res.adjustment) {
        setStallAlert(res.adjustment);
      } else {
        setStallAlert(null);
      }
      await loadWeightLogs();
    } catch (err) {
      console.error('Failed to record check-in:', err);
    } finally {
      setIsLogging(false);
    }
  };

  const handleDeleteCheckIn = async (id) => {
    try {
      await deleteWeightLog(id);
      await loadWeightLogs();
    } catch (err) {
      console.error('Failed to delete check-in log:', err);
    }
  };

  // Recharts: Combined chronological timeline of projected target + actual check-ins
  const chartData = useMemo(() => {
    const map = new Map();

    (biometrics?.weight_projection || []).forEach((pt) => {
      const d = pt.date;
      if (!d) return;
      map.set(d, {
        date: d,
        timestamp: Date.parse(d) || 0,
        projected_weight_kg: pt.projected_weight_kg ?? pt.weight_kg,
        actual_weight_kg: null,
        notes: null,
      });
    });

    (weightLogs || []).forEach((l) => {
      const d = l.date || l.logged_at;
      if (!d) return;
      if (map.has(d)) {
        const entry = map.get(d);
        entry.actual_weight_kg = l.weight_kg;
        if (l.notes) entry.notes = l.notes;
      } else {
        map.set(d, {
          date: d,
          timestamp: Date.parse(d) || 0,
          projected_weight_kg: null,
          actual_weight_kg: l.weight_kg,
          notes: l.notes || null,
        });
      }
    });

    return Array.from(map.values()).sort((a, b) => a.timestamp - b.timestamp);
  }, [biometrics?.weight_projection, weightLogs]);

  const yDomain = useMemo(() => {
    const vals = [];
    chartData.forEach((p) => {
      if (typeof p.projected_weight_kg === 'number') vals.push(p.projected_weight_kg);
      if (typeof p.actual_weight_kg === 'number') vals.push(p.actual_weight_kg);
    });
    if (biometrics?.target_weight_kg) vals.push(biometrics.target_weight_kg);
    if (vals.length === 0) return [60, 80];
    const minW = Math.min(...vals);
    const maxW = Math.max(...vals);
    return [Math.floor(minW - 2), Math.ceil(maxW + 2)];
  }, [chartData, biometrics?.target_weight_kg]);

  if (!biometrics) return null;

  const targetCals = biometrics.target_calories;
  const plannedCals = planSummary?.calories || targetCals;

  const targetP = biometrics.protein_target_g;
  const plannedP = planSummary?.protein_g || targetP;

  const targetC = biometrics.carbs_target_g;
  const plannedC = planSummary?.carbs_g || targetC;

  const targetF = biometrics.fats_target_g;
  const plannedF = planSummary?.fats_g || targetF;

  const plannedFiber = planSummary?.fiber_g || 28.0;

  const getHonestPercentage = (actual, target) => {
    if (!target || target <= 0) return 100;
    return Math.round((actual / target) * 100);
  };

  const pPct = getHonestPercentage(plannedP, targetP);
  const cPct = getHonestPercentage(plannedC, targetC);
  const fPct = getHonestPercentage(plannedF, targetF);
  const calPct = getHonestPercentage(plannedCals, targetCals);

  const formatHonestDelta = (actual, target, unit = 'g') => {
    const diff = Math.round((actual - target) * 10) / 10;
    if (diff > 0) return `+${diff}${unit} over`;
    if (diff < 0) return `${diff}${unit} deficit`;
    return 'exact target';
  };

  return (
    <div className="relative z-10 max-w-7xl mx-auto py-8 px-4 sm:px-6 space-y-8 animate-fade-in">
      {/* Top Banner: Physique Roadmap Status */}
      <div className="glass-card rounded-3xl p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6 border border-white/12 hover:border-emerald-400/35 transition-all">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider bg-emerald-500/15 text-emerald-300 border border-emerald-400/30">
              Active Strategy: {goal?.replace('_', ' ')}
            </span>
            <span className="text-xs text-[#A3B5AD] font-medium">
              BMR Formula:{' '}
              <strong className="text-[#F3F7F5] capitalize">
                {biometrics.bmr_formula?.replace('_', ' ')}
              </strong>
            </span>
          </div>

          <h2 className="text-2xl sm:text-3xl font-black text-[#F3F7F5]">
            Daily Target:{' '}
            <span className="text-emerald-400 font-mono-num">{targetCals} kcal</span>
          </h2>
          <p className="text-xs sm:text-sm text-[#A3B5AD] max-w-2xl leading-relaxed">
            Calculated from BMR ({biometrics.bmr} kcal) × Activity Multiplier → TDEE ({biometrics.tdee} kcal), calibrated over ~{biometrics.estimated_weeks} weeks.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={onNavigateToMeals}
            className="px-5 py-3 bg-gradient-to-r from-emerald-500 to-emerald-400 hover:from-emerald-400 hover:to-emerald-300 text-[#0B0F0E] font-extrabold text-xs rounded-2xl shadow-emerald-glow transition-all flex items-center gap-2 hover:-translate-y-0.5"
          >
            <span>View 7-Day Meal Timetable ↗</span>
          </button>
        </div>
      </div>

      {/* 4 Biometrics Metric Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="glass-card rounded-2xl p-5 space-y-1 hover:-translate-y-0.5 hover:border-emerald-400/35 transition-all">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#A3B5AD]">
            Basal Metabolic Rate
          </span>
          <div className="text-2xl font-black text-[#F3F7F5] font-mono-num">
            {biometrics.bmr} <span className="text-xs font-normal text-[#A3B5AD]">kcal/day</span>
          </div>
          <p className="text-[11px] text-[#A3B5AD]/80">Resting cellular baseline</p>
        </div>

        <div className="glass-card rounded-2xl p-5 space-y-1 hover:-translate-y-0.5 hover:border-orange-400/35 transition-all">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#A3B5AD]">
            Total Expenditure (TDEE)
          </span>
          <div className="text-2xl font-black text-orange-400 font-mono-num">
            {biometrics.tdee} <span className="text-xs font-normal text-[#A3B5AD]">kcal/day</span>
          </div>
          <p className="text-[11px] text-[#A3B5AD]/80">Maintenance energy burn</p>
        </div>

        <div className="glass-card rounded-2xl p-5 space-y-1 hover:-translate-y-0.5 hover:border-emerald-400/35 transition-all">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#A3B5AD]">
            Lean Body Mass (LBM)
          </span>
          <div className="text-2xl font-black text-emerald-400 font-mono-num">
            {biometrics.lbm_kg ? `${biometrics.lbm_kg} kg` : 'Standard Est.'}
          </div>
          <p className="text-[11px] text-[#A3B5AD]/80">
            {biometrics.body_fat_pct ? `${biometrics.body_fat_pct}% Body Fat` : 'Body fat not specified'}
          </p>
        </div>

        <div className="glass-card rounded-2xl p-5 space-y-1 hover:-translate-y-0.5 hover:border-emerald-400/35 transition-all">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#A3B5AD]">
            Skeletal Muscle Mass
          </span>
          <div className="text-2xl font-black text-emerald-300 font-mono-num">
            {biometrics.smm_kg ? `${biometrics.smm_kg} kg` : 'Standard Est.'}
          </div>
          <p className="text-[11px] text-[#A3B5AD]/80">
            {biometrics.skeletal_muscle_pct
              ? `${biometrics.skeletal_muscle_pct}% of total weight`
              : 'Estimated from LBM'}
          </p>
        </div>
      </div>

      {/* Macro Tracking & Honest Target Display Cards */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-extrabold text-[#F3F7F5] flex items-center gap-2">
            <Target className="w-5 h-5 text-emerald-400" /> Daily Macro Breakdown & Honest Compliance
          </h3>
          <span className="text-xs text-[#A3B5AD] font-medium hidden sm:inline">
            Identity: Calories = 4P + 4C + 9F
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Calories Card */}
          <div className="glass-card rounded-2xl p-5 space-y-3 hover:-translate-y-0.5 hover:border-orange-400/35 transition-all">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-[#F3F7F5]">Calories</span>
              <span
                className={`text-[11px] font-bold px-2 py-0.5 rounded-lg border ${
                  calPct > 105
                    ? 'bg-orange-950/60 text-orange-300 border-orange-400/30'
                    : 'bg-emerald-950/60 text-emerald-300 border-emerald-400/30'
                }`}
              >
                {calPct}% ({formatHonestDelta(plannedCals, targetCals, 'kcal')})
              </span>
            </div>

            <div className="flex items-baseline justify-between font-mono-num">
              <span className="text-2xl font-black text-[#F3F7F5]">{plannedCals}</span>
              <span className="text-xs text-[#A3B5AD]">/ {targetCals} kcal</span>
            </div>

            <div className="w-full bg-white/10 rounded-full h-2 overflow-hidden">
              <div
                className="bg-gradient-to-r from-orange-500 to-orange-400 h-2 rounded-full transition-all duration-500"
                style={{ width: `${Math.min(100, calPct)}%` }}
              ></div>
            </div>
          </div>

          {/* Protein Card */}
          <div className="glass-card rounded-2xl p-5 space-y-3 hover:-translate-y-0.5 hover:border-emerald-400/35 transition-all">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-emerald-400">Protein</span>
              <span
                className={`text-[11px] font-bold px-2 py-0.5 rounded-lg border ${
                  pPct >= 100
                    ? 'bg-emerald-950/60 text-emerald-300 border-emerald-400/30'
                    : 'bg-rose-950/60 text-rose-300 border-rose-400/30'
                }`}
              >
                {pPct}% ({formatHonestDelta(plannedP, targetP, 'g')})
              </span>
            </div>

            <div className="flex items-baseline justify-between font-mono-num">
              <span className="text-2xl font-black text-[#F3F7F5]">{plannedP}g</span>
              <span className="text-xs text-[#A3B5AD]">/ {targetP}g</span>
            </div>

            <div className="w-full bg-white/10 rounded-full h-2 overflow-hidden">
              <div
                className="bg-gradient-to-r from-emerald-500 to-emerald-400 h-2 rounded-full transition-all duration-500"
                style={{ width: `${Math.min(100, pPct)}%` }}
              ></div>
            </div>
          </div>

          {/* Carbs Card */}
          <div className="glass-card rounded-2xl p-5 space-y-3 hover:-translate-y-0.5 hover:border-emerald-400/35 transition-all">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-teal-300">Carbs</span>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-teal-950/60 text-teal-300 border border-teal-400/30">
                {cPct}% ({formatHonestDelta(plannedC, targetC, 'g')})
              </span>
            </div>

            <div className="flex items-baseline justify-between font-mono-num">
              <span className="text-2xl font-black text-[#F3F7F5]">{plannedC}g</span>
              <span className="text-xs text-[#A3B5AD]">/ {targetC}g</span>
            </div>

            <div className="w-full bg-white/10 rounded-full h-2 overflow-hidden">
              <div
                className="bg-gradient-to-r from-teal-500 to-emerald-300 h-2 rounded-full transition-all duration-500"
                style={{ width: `${Math.min(100, cPct)}%` }}
              ></div>
            </div>
          </div>

          {/* Fats Card */}
          <div className="glass-card rounded-2xl p-5 space-y-3 hover:-translate-y-0.5 hover:border-orange-400/35 transition-all">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-orange-300">Fats</span>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-orange-950/60 text-orange-300 border border-orange-400/30">
                {fPct}% ({formatHonestDelta(plannedF, targetF, 'g')})
              </span>
            </div>

            <div className="flex items-baseline justify-between font-mono-num">
              <span className="text-2xl font-black text-[#F3F7F5]">{plannedF}g</span>
              <span className="text-xs text-[#A3B5AD]">/ {targetF}g</span>
            </div>

            <div className="w-full bg-white/10 rounded-full h-2 overflow-hidden">
              <div
                className="bg-gradient-to-r from-orange-500 to-orange-300 h-2 rounded-full transition-all duration-500"
                style={{ width: `${Math.min(100, fPct)}%` }}
              ></div>
            </div>
          </div>
        </div>

        {/* Micronutrient & Produce Tracker */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 glass-card p-4 rounded-2xl">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-emerald-500/15 text-emerald-400 border border-emerald-400/25">
              <Carrot className="w-5 h-5" />
            </div>
            <div>
              <span className="text-xs font-bold text-[#F3F7F5]">Vegetable Intake</span>
              <p className="text-xs text-[#A3B5AD]">~200g / day (1.4 kg weekly target)</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-orange-500/15 text-orange-400 border border-orange-400/25">
              <Apple className="w-5 h-5" />
            </div>
            <div>
              <span className="text-xs font-bold text-[#F3F7F5]">Fruit Intake</span>
              <p className="text-xs text-[#A3B5AD]">1 fresh fruit / day (7 servings weekly)</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-emerald-500/15 text-emerald-300 border border-emerald-400/25">
              <Flame className="w-5 h-5" />
            </div>
            <div>
              <span className="text-xs font-bold text-[#F3F7F5]">Dietary Fiber</span>
              <p className="text-xs text-emerald-400 font-mono-num">
                {plannedFiber}g / day (Healthy Gut Target)
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Weight Projection Chart & Weight Check-In Widget Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Recharts Weight Projection Curve & Actual Overlays (7 cols) */}
        <div className="lg:col-span-7 glass-card rounded-3xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold uppercase tracking-wider text-[#F3F7F5] flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-emerald-400" /> Projected Weight Curve vs Actuals
              </h3>
              <p className="text-[11px] text-[#A3B5AD] mt-0.5">
                Target: {biometrics.target_weight_kg} kg (~{biometrics.estimated_weeks} weeks)
              </p>
            </div>

            <div className="flex items-center gap-3 text-[11px]">
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-0.5 border-t-2 border-dashed border-orange-400"></span>
                <span className="text-[#A3B5AD]">Projected Target</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400"></span>
                <span className="text-[#A3B5AD]">Actual Check-In</span>
              </div>
            </div>
          </div>

          <div className="h-64 w-full pt-2">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ top: 10, right: 15, left: -10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
                <XAxis
                  dataKey="date"
                  stroke="#A3B5AD"
                  tick={{ fontSize: 11, fill: '#A3B5AD' }}
                  tickFormatter={(dStr) => {
                    const d = new Date(dStr);
                    if (isNaN(d.getTime())) return dStr;
                    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
                  }}
                />
                <YAxis
                  stroke="#A3B5AD"
                  domain={yDomain}
                  unit="kg"
                  tick={{ fontSize: 11, fill: '#A3B5AD' }}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'rgba(16, 22, 20, 0.92)',
                    backdropFilter: 'blur(12px)',
                    borderColor: 'rgba(255, 255, 255, 0.14)',
                    borderRadius: '14px',
                    color: '#F3F7F5',
                    fontSize: '12px',
                    boxShadow: '0 12px 32px rgba(0,0,0,0.5)',
                  }}
                  labelFormatter={(dStr) => {
                    const d = new Date(dStr);
                    if (isNaN(d.getTime())) return `Date: ${dStr}`;
                    return d.toLocaleDateString('en-US', {
                      weekday: 'short',
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    });
                  }}
                  formatter={(val, name) => [
                    `${val} kg`,
                    name === 'projected_weight_kg' ? 'Projected Target' : 'Actual Check-In',
                  ]}
                />
                <Line
                  type="monotone"
                  dataKey="projected_weight_kg"
                  name="projected_weight_kg"
                  stroke="#F97316"
                  strokeWidth={2.5}
                  strokeDasharray="4 4"
                  dot={{ r: 3, fill: '#F97316' }}
                  activeDot={{ r: 5 }}
                  connectNulls={true}
                />
                <Line
                  type="monotone"
                  dataKey="actual_weight_kg"
                  name="actual_weight_kg"
                  stroke="#34D399"
                  strokeWidth={3}
                  dot={{ r: 5, fill: '#34D399', strokeWidth: 2, stroke: '#0B0F0E' }}
                  activeDot={{ r: 7 }}
                  connectNulls={true}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Weekly Weight Check-In & Stall Adjuster Widget (5 cols) */}
        <div className="lg:col-span-5 glass-card rounded-3xl p-6 space-y-4">
          <div>
            <h3 className="text-sm font-bold uppercase tracking-wider text-[#F3F7F5] flex items-center gap-2">
              <Scale className="w-4 h-4 text-emerald-400" /> Weekly Weight Check-In
            </h3>
            <p className="text-xs text-[#A3B5AD] mt-1">
              Log your weigh-in. If weight stalls for 2 consecutive check-ins, NutriForge auto-recalibrates ±150 kcal.
            </p>
          </div>

          {stallAlert && (
            <div className="p-3.5 bg-orange-950/60 border border-orange-400/40 rounded-2xl text-xs space-y-1 text-orange-200">
              <div className="flex items-center gap-1.5 font-bold text-orange-400">
                <AlertCircle className="w-4 h-4" /> Plateau Detected!
              </div>
              <p className="text-[11px] leading-relaxed">{stallAlert.message}</p>
            </div>
          )}

          <form onSubmit={handleLogWeightSubmit} className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                step="0.1"
                min="20"
                max="400"
                placeholder="Weight (kg)"
                value={newWeight}
                onChange={(e) => setNewWeight(e.target.value)}
                className="px-3.5 py-2.5 bg-[#0B0F0E]/75 border border-white/12 rounded-xl text-xs font-semibold text-[#F3F7F5] focus:outline-none focus:border-emerald-400"
                required
              />
              <input
                type="text"
                placeholder="Notes (e.g. Week 1)"
                value={newNotes}
                onChange={(e) => setNewNotes(e.target.value)}
                className="px-3.5 py-2.5 bg-[#0B0F0E]/75 border border-white/12 rounded-xl text-xs text-[#F3F7F5] focus:outline-none focus:border-emerald-400"
              />
            </div>

            <button
              type="submit"
              disabled={isLogging || !newWeight}
              className="w-full py-2.5 bg-gradient-to-r from-emerald-500 to-emerald-400 hover:from-emerald-400 hover:to-emerald-300 text-[#0B0F0E] font-extrabold text-xs rounded-xl shadow-emerald-glow transition-all flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              <span>{isLogging ? 'Recording...' : 'Record Check-In'}</span>
            </button>
          </form>

          <div className="space-y-2 pt-2 border-t border-white/10 max-h-52 overflow-y-auto">
            {weightLogs.length === 0 ? (
              <p className="text-xs text-[#A3B5AD]/70 text-center py-4">
                No weekly check-ins logged yet. Log your first morning weight above.
              </p>
            ) : (
              weightLogs
                .slice()
                .reverse()
                .map((l) => (
                  <div
                    key={l.id}
                    className="flex items-center justify-between text-xs px-3.5 py-2.5 glass-subcard rounded-xl group"
                  >
                    <div>
                      <span className="font-mono-num text-emerald-400 font-bold text-sm">
                        {l.weight_kg} kg
                      </span>
                      {l.notes && (
                        <span className="text-[11px] text-[#A3B5AD] ml-2">({l.notes})</span>
                      )}
                    </div>
                    <div className="flex items-center gap-2.5">
                      <span className="text-[10px] text-[#A3B5AD] font-mono-num">
                        {l.date || l.logged_at}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDeleteCheckIn(l.id)}
                        className="text-[#A3B5AD]/60 hover:text-rose-400 p-1 transition-colors"
                        title="Delete check-in"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
