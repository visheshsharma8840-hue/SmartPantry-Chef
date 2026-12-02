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
import { usePhotoTheme } from '../context/PhotoThemeContext';

export default function DashboardView({
  biometrics,
  planSummary,
  goal,
  onNavigateToMeals,
}) {
  const { activePalette } = usePhotoTheme();
  const [weightLogs, setWeightLogs] = useState([]);
  const [newWeight, setNewWeight] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [stallAlert, setStallAlert] = useState(null);
  const [isLogging, setIsLogging] = useState(false);

  const primaryStroke = activePalette?.hex || '#EA8044';
  const softStroke = activePalette?.softHex || '#FDBA74';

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
      if (res?.adjustment) {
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
      {/* Top Banner */}
      <div className="glass-card rounded-3xl p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider theme-accent-badge">
              Active Strategy: {goal?.replace('_', ' ')}
            </span>
            <span className="text-xs text-[#D5E2DC] font-medium">
              BMR Formula:{' '}
              <strong className="text-[#F3F7F5] capitalize">
                {biometrics.bmr_formula?.replace('_', ' ')}
              </strong>
            </span>
          </div>

          <h2 className="text-2xl sm:text-3xl font-black text-[#F3F7F5]">
            Daily Target:{' '}
            <span className="theme-accent-text font-mono-num">{targetCals} kcal</span>
          </h2>
          <p className="text-xs sm:text-sm text-[#D5E2DC] max-w-2xl leading-relaxed">
            Calculated from BMR ({biometrics.bmr} kcal) × Activity Multiplier → TDEE ({biometrics.tdee} kcal), calibrated over ~{biometrics.estimated_weeks} weeks.
          </p>
        </div>

        <button
          onClick={onNavigateToMeals}
          className="px-5 py-3 theme-accent-bg font-extrabold text-xs rounded-2xl flex items-center gap-2 hover:-translate-y-0.5 self-start md:self-center"
        >
          <span>View 7-Day Meal Timetable ↗</span>
        </button>
      </div>

      {/* 4 Biometrics Metric Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Basal Metabolic Rate', val: `${biometrics.bmr}`, unit: 'kcal/day', sub: 'Resting cellular baseline' },
          { label: 'Total Expenditure (TDEE)', val: `${biometrics.tdee}`, unit: 'kcal/day', sub: 'Maintenance energy burn', accent: true },
          {
            label: 'Lean Body Mass (LBM)',
            val: biometrics.lbm_kg ? `${biometrics.lbm_kg} kg` : 'Standard Est.',
            unit: '',
            sub: biometrics.body_fat_pct ? `${biometrics.body_fat_pct}% Body Fat` : 'Body fat not specified',
          },
          {
            label: 'Skeletal Muscle Mass',
            val: biometrics.smm_kg ? `${biometrics.smm_kg} kg` : 'Standard Est.',
            unit: '',
            sub: biometrics.skeletal_muscle_pct
              ? `${biometrics.skeletal_muscle_pct}% of total weight`
              : 'Estimated from LBM',
          },
        ].map((card) => (
          <div key={card.label} className="glass-card rounded-2xl p-5 space-y-1 hover:-translate-y-0.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#D5E2DC]">
              {card.label}
            </span>
            <div
              className={`text-2xl font-black font-mono-num ${
                card.accent ? 'theme-accent-text' : 'text-[#F3F7F5]'
              }`}
            >
              {card.val}{' '}
              {card.unit && <span className="text-xs font-normal text-[#A3B5AD]">{card.unit}</span>}
            </div>
            <p className="text-[11px] text-[#A3B5AD]">{card.sub}</p>
          </div>
        ))}
      </div>

      {/* Macro Tracking Cards */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-extrabold text-[#F3F7F5] flex items-center gap-2">
            <Target className="w-5 h-5 theme-accent-text" /> Daily Macro Breakdown & Honest Compliance
          </h3>
          <span className="text-xs text-[#D5E2DC] font-medium hidden sm:inline">
            Identity: Calories = 4P + 4C + 9F
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { name: 'Calories', planned: plannedCals, target: targetCals, pct: calPct, unit: 'kcal' },
            { name: 'Protein', planned: `${plannedP}g`, target: `${targetP}g`, pct: pPct, unit: 'g', rawPlanned: plannedP, rawTarget: targetP },
            { name: 'Carbs', planned: `${plannedC}g`, target: `${targetC}g`, pct: cPct, unit: 'g', rawPlanned: plannedC, rawTarget: targetC },
            { name: 'Fats', planned: `${plannedF}g`, target: `${targetF}g`, pct: fPct, unit: 'g', rawPlanned: plannedF, rawTarget: targetF },
          ].map((m) => (
            <div key={m.name} className="glass-card rounded-2xl p-5 space-y-3 hover:-translate-y-0.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider theme-accent-text">
                  {m.name}
                </span>
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg theme-accent-badge">
                  {m.pct}% ({formatHonestDelta(m.rawPlanned ?? plannedCals, m.rawTarget ?? targetCals, m.unit)})
                </span>
              </div>

              <div className="flex items-baseline justify-between font-mono-num">
                <span className="text-2xl font-black text-[#F3F7F5]">{m.planned}</span>
                <span className="text-xs text-[#D5E2DC]">/ {m.target}</span>
              </div>

              <div className="w-full bg-white/10 rounded-full h-2 overflow-hidden">
                <div
                  className="h-2 rounded-full transition-all duration-500 theme-accent-bg"
                  style={{ width: `${Math.min(100, m.pct)}%` }}
                ></div>
              </div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 glass-card p-4 rounded-2xl">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl theme-accent-badge">
              <Carrot className="w-5 h-5" />
            </div>
            <div>
              <span className="text-xs font-bold text-[#F3F7F5]">Vegetable Intake</span>
              <p className="text-xs text-[#D5E2DC]">~200g / day (1.4 kg weekly target)</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl theme-accent-badge">
              <Apple className="w-5 h-5" />
            </div>
            <div>
              <span className="text-xs font-bold text-[#F3F7F5]">Fruit Intake</span>
              <p className="text-xs text-[#D5E2DC]">1 fresh fruit / day (7 servings weekly)</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl theme-accent-badge">
              <Flame className="w-5 h-5" />
            </div>
            <div>
              <span className="text-xs font-bold text-[#F3F7F5]">Dietary Fiber</span>
              <p className="text-xs theme-accent-text font-mono-num">
                {plannedFiber}g / day (Healthy Gut Target)
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Weight Projection Chart & Check-In */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 glass-card rounded-3xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold uppercase tracking-wider text-[#F3F7F5] flex items-center gap-2">
                <TrendingUp className="w-4 h-4 theme-accent-text" /> Projected Weight Curve vs Actuals
              </h3>
              <p className="text-[11px] text-[#D5E2DC] mt-0.5">
                Target: {biometrics.target_weight_kg} kg (~{biometrics.estimated_weeks} weeks)
              </p>
            </div>

            <div className="flex items-center gap-3 text-[11px]">
              <div className="flex items-center gap-1.5">
                <span
                  className="w-3 h-0.5 border-t-2 border-dashed"
                  style={{ borderColor: softStroke }}
                ></span>
                <span className="text-[#D5E2DC]">Projected Target</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span
                  className="w-2.5 h-2.5 rounded-full"
                  style={{ backgroundColor: primaryStroke }}
                ></span>
                <span className="text-[#D5E2DC]">Actual Check-In</span>
              </div>
            </div>
          </div>

          <div className="h-64 w-full pt-2">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ top: 10, right: 15, left: -10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.10)" />
                <XAxis
                  dataKey="date"
                  stroke="#D5E2DC"
                  tick={{ fontSize: 11, fill: '#D5E2DC' }}
                  tickFormatter={(dStr) => {
                    const d = new Date(dStr);
                    if (isNaN(d.getTime())) return dStr;
                    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
                  }}
                />
                <YAxis
                  stroke="#D5E2DC"
                  domain={yDomain}
                  unit="kg"
                  tick={{ fontSize: 11, fill: '#D5E2DC' }}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: `rgba(${activePalette?.surfaceRgb || '16, 22, 20'}, 0.92)`,
                    backdropFilter: 'blur(14px)',
                    borderColor: `rgba(${activePalette?.accentRgb || '234, 128, 68'}, 0.45)`,
                    borderRadius: '14px',
                    color: '#F3F7F5',
                    fontSize: '12px',
                    boxShadow: '0 12px 32px rgba(0,0,0,0.55)',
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
                  stroke={softStroke}
                  strokeWidth={2.5}
                  strokeDasharray="4 4"
                  dot={{ r: 3, fill: softStroke }}
                  activeDot={{ r: 5 }}
                  connectNulls={true}
                />
                <Line
                  type="monotone"
                  dataKey="actual_weight_kg"
                  name="actual_weight_kg"
                  stroke={primaryStroke}
                  strokeWidth={3}
                  dot={{ r: 5, fill: primaryStroke, strokeWidth: 2, stroke: '#0B0F0E' }}
                  activeDot={{ r: 7 }}
                  connectNulls={true}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Weekly Weight Check-In */}
        <div className="lg:col-span-5 glass-card rounded-3xl p-6 space-y-4">
          <div>
            <h3 className="text-sm font-bold uppercase tracking-wider text-[#F3F7F5] flex items-center gap-2">
              <Scale className="w-4 h-4 theme-accent-text" /> Weekly Weight Check-In
            </h3>
            <p className="text-xs text-[#D5E2DC] mt-1">
              Log your weigh-in. If weight stalls for 2 consecutive check-ins, NutriForge auto-recalibrates ±150 kcal.
            </p>
          </div>

          {stallAlert && (
            <div className="p-3.5 theme-accent-badge rounded-2xl text-xs space-y-1">
              <div className="flex items-center gap-1.5 font-bold">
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
                className="px-3.5 py-2.5 theme-input rounded-xl text-xs font-semibold"
                required
              />
              <input
                type="text"
                placeholder="Notes (e.g. Week 1)"
                value={newNotes}
                onChange={(e) => setNewNotes(e.target.value)}
                className="px-3.5 py-2.5 theme-input rounded-xl text-xs"
              />
            </div>

            <button
              type="submit"
              disabled={isLogging || !newWeight}
              className="w-full py-2.5 theme-accent-bg font-extrabold text-xs rounded-xl flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              <span>{isLogging ? 'Recording...' : 'Record Check-In'}</span>
            </button>
          </form>

          <div className="space-y-2 pt-2 border-t border-white/15 max-h-52 overflow-y-auto">
            {weightLogs.length === 0 ? (
              <p className="text-xs text-[#D5E2DC]/75 text-center py-4">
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
                      <span className="font-mono-num theme-accent-text font-bold text-sm">
                        {l.weight_kg} kg
                      </span>
                      {l.notes && (
                        <span className="text-[11px] text-[#D5E2DC] ml-2">({l.notes})</span>
                      )}
                    </div>
                    <div className="flex items-center gap-2.5">
                      <span className="text-[10px] text-[#D5E2DC] font-mono-num">
                        {l.date || l.logged_at}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDeleteCheckIn(l.id)}
                        className="text-[#A3B5AD] hover:text-rose-400 p-1 transition-colors"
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
