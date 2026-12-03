import { useEffect, useState } from "react";
import { api } from "../services/api";
import { formatNumber } from "../lib/utils";
import { TrendChart } from "../components/TrendChart";
import { AnimatedNumber } from "../components/AnimatedNumber";
import { RadialGauge } from "../components/RadialGauge";

export function SustainabilityLCA() {
  const [summary, setSummary] = useState<any>(null);
  const [timeseries, setTimeseries] = useState<any[]>([]);
  const [efficiency, setEfficiency] = useState<any[]>([]);

  useEffect(() => {
    api.getLcaSummary().then(setSummary);
    api.getLcaTimeseries().then(setTimeseries);
    api.getLcaEfficiency().then(setEfficiency);
  }, []);

  if (!summary) return <div className="loading-state"><div className="loading-spinner" /> Loading LCA footprint data...</div>;

  const currentEff = efficiency.length > 0 ? efficiency[efficiency.length - 1].avg_efficiency : 0;

  return (
    <div className="space-y-8 text-left">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-headline-xl text-headline-xl font-bold text-primary tracking-tight">
            Dynamic LCA & Carbon Tracker
          </h1>
          <p className="font-body-md text-body-md text-on-surface-variant mt-1">
            Tracking energy loss (kWh) from RF power deviations and translating into CO₂ emissions (0.42 kg/kWh).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="px-3 py-1 rounded-full bg-surface-container font-label-caps text-label-caps text-on-surface">
            EPA Grid Factor: 0.42 kg CO₂/kWh
          </span>
        </div>
      </div>

      {/* Top 3 Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Radial Efficiency Gauge Card */}
        <div className="bg-surface-white rounded-3xl p-6 md:p-8 border border-outline-variant/30 shadow-[0_8px_32px_-4px_rgba(61,58,64,0.04)] flex flex-col items-center justify-center text-center">
          <RadialGauge
            value={currentEff}
            label="Current Energy Efficiency"
            sublabel="Efficiency"
            size={180}
            strokeWidth={14}
            color={currentEff >= 0.90 ? '#10B981' : currentEff >= 0.85 ? '#F59E0B' : '#FB8D7E'}
          />
          <div className="text-sm text-on-surface-variant mt-4">
            Baseline: <strong className="text-primary font-bold">{(summary.avg_efficiency * 100).toFixed(1)}%</strong> <br />
            Cleanroom Fab Target: <strong className="text-primary font-bold">95.0%</strong>
          </div>
        </div>

        {/* Total Energy Loss Card */}
        <div className="bg-white rounded-2xl p-6 md:p-8 border border-slate-200/80 shadow-[0_4px_20px_-4px_rgba(0,0,0,0.04)] relative overflow-hidden flex flex-col justify-between group hover:shadow-md transition-all">
          <div className="h-1 absolute top-0 inset-x-0 bg-gradient-to-r from-amber-400 to-orange-500" />
          <div className="flex items-start justify-between">
            <span className="text-[11px] font-mono font-semibold tracking-wider text-slate-500 uppercase">CUMULATIVE ENERGY LOSS</span>
            <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <span className="material-symbols-outlined text-[18px]">bolt</span>
            </div>
          </div>
          <div className="my-4">
            <div className="font-headline-xl text-3xl md:text-4xl font-extrabold text-amber-600">
              <AnimatedNumber value={summary.total_energy_loss_kwh || 0} formatFn={v => formatNumber(v, 2)} />
            </div>
            <span className="text-xs font-mono text-slate-400">kWh Lost</span>
          </div>
          <div className="pt-3 border-t border-slate-100 font-mono text-xs text-slate-500">
            Avg: {formatNumber(summary.avg_energy_loss_kwh || 0, 4)} kWh <br />
            Peak anomaly: {formatNumber(summary.max_energy_loss_kwh || 0, 4)} kWh
          </div>
        </div>

        {/* Total CO2 Emissions Card */}
        <div className="bg-white rounded-2xl p-6 md:p-8 border border-slate-200/80 shadow-[0_4px_20px_-4px_rgba(0,0,0,0.04)] relative overflow-hidden flex flex-col justify-between group hover:shadow-md transition-all">
          <div className="h-1 absolute top-0 inset-x-0 bg-gradient-to-r from-emerald-500 to-teal-500" />
          <div className="flex items-start justify-between">
            <span className="text-[11px] font-mono font-semibold tracking-wider text-slate-500 uppercase">CLEANROOM CARBON FOOTPRINT</span>
            <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <span className="material-symbols-outlined text-[18px]">eco</span>
            </div>
          </div>
          <div className="my-4">
            <div className="font-headline-xl text-3xl md:text-4xl font-extrabold text-emerald-600">
              <AnimatedNumber value={summary.total_co2_emissions_kg || 0} formatFn={v => formatNumber(v, 2)} />
            </div>
            <span className="text-xs font-mono text-slate-400">kg CO₂ Equivalent</span>
          </div>
          <div className="pt-3 border-t border-slate-100 font-mono text-xs text-slate-500">
            Grid Intensity: 0.42 kg/kWh <br />
            Avg: {formatNumber(summary.avg_co2_emission_kg || 0, 4)} kg
          </div>
        </div>
      </div>

      {/* 2 Charts Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-surface-white rounded-3xl p-6 md:p-8 border border-outline-variant/30 shadow-[0_8px_32px_-4px_rgba(61,58,64,0.04)] space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-outline-variant/20">
            <div>
              <h2 className="font-headline-md text-headline-md font-bold text-primary">Energy Loss Progression (kWh)</h2>
              <p className="text-xs text-on-surface-variant font-mono mt-0.5">
                Y-axis: Energy lost due to RF drift (kWh) · X-axis: Sequential PCB production run index
              </p>
            </div>
            <span className="material-symbols-outlined text-secondary text-[20px]">trending_up</span>
          </div>
          <TrendChart
            data={timeseries}
            xKey="index"
            yKey="energy_loss_kwh"
            xLabel="PCB Production Run Index"
            yLabel="Energy Loss (kWh)"
            color="var(--accent-primary)"
            height={280}
          />
        </div>

        <div className="bg-surface-white rounded-3xl p-6 md:p-8 border border-outline-variant/30 shadow-[0_8px_32px_-4px_rgba(61,58,64,0.04)] space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-outline-variant/20">
            <div>
              <h2 className="font-headline-md text-headline-md font-bold text-primary">Efficiency Tracking</h2>
              <p className="text-xs text-on-surface-variant font-mono mt-0.5">
                Y-axis: Energy efficiency ratio (Cleanroom Target: 95%) · X-axis: Sequential PCB production run index
              </p>
            </div>
            <span className="material-symbols-outlined text-emerald-600 text-[20px]">verified</span>
          </div>
          <TrendChart
            data={efficiency}
            xKey="index"
            yKey="avg_efficiency"
            xLabel="PCB Production Run Index"
            yLabel="Efficiency (Ratio)"
            target={0.95}
            color="#10B981"
            height={280}
          />
        </div>
      </div>
    </div>
  );
}
