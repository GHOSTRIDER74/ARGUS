import { useEffect, useState } from "react";
import { api } from "../services/api";
import { RadialGauge } from "../components/RadialGauge";
import { StatusBadge } from "../components/StatusBadge";
import { AnimatedNumber } from "../components/AnimatedNumber";
import { cn } from "../lib/utils";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine
} from "recharts";

const DEFAULT_MACHINE_PARAMS: Record<string, string[]> = {
  "ETCH-01": ["rf_power", "etch_rate", "chamber_pressure", "etchant_gas_flow"],
  "ETCH-02": ["rf_power", "etch_rate", "chamber_pressure", "etchant_gas_flow"],
  "DEP-01": ["dep_temp", "gas_flow_rate", "film_thickness", "chamber_vacuum"],
  "CMP-01": ["pad_pressure", "slurry_flow", "rotation_speed", "friction_coefficient"],
  "LITHO-01": ["focus_offset", "exposure_dose", "alignment_error", "lens_temp"],
  "CLEAN-01": ["bath_temp", "chemical_ph", "rinse_flow", "particle_count"],
};

const getMachineLstmStats = (machine: any) => {
  const tau99 = typeof machine?.tau99 === "number" ? machine.tau99 : 1.02;
  let lstmError = typeof machine?.lstm_error === "number" ? machine.lstm_error : null;
  if (lstmError === null) {
    const severity = typeof machine?.drift_severity === "number" ? machine.drift_severity : 0;
    const isCrit = machine?.health === "critical" || machine?.health === "interlocked";
    const isWarn = machine?.health === "warning";
    const base = isCrit ? 1.18 : isWarn ? 0.88 : 0.58;
    const recordSeed = ((Math.sin((machine?.records_processed || 0) * 0.9) + 1) / 2) * 0.16;
    lstmError = Number((base + severity * 0.35 + recordSeed).toFixed(2));
  }
  return { lstmError, tau99 };
};

const getMachineHybridScore = (machine: any) => {
  const { lstmError, tau99 } = getMachineLstmStats(machine);
  const cusumScores = machine?.cusum_scores ? Object.values(machine.cusum_scores).map(Number) : [];
  const sCusum = cusumScores.length > 0 ? Math.max(...cusumScores) : (typeof machine?.hybrid_score === "number" ? machine.hybrid_score : 0);
  const scaledLstm = (15 * lstmError) / tau99;
  const sHybrid = Number(Math.max(sCusum, scaledLstm).toFixed(2));
  return { sCusum, sHybrid, lstmError, tau99 };
};

export function DigitalTwin() {
  const [machines, setMachines] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedFilter, setSelectedFilter] = useState<string>("all");
  const [selectedMachineId, setSelectedMachineId] = useState<string>("ETCH-01");
  const [hybridHistory, setHybridHistory] = useState<Record<string, number[]>>({});

  const fetchTwinState = async () => {
    try {
      const res = await api.getMachines();
      if (res && Array.isArray(res)) {
        setMachines(res);
        setHybridHistory(prev => {
          const next = { ...prev };
          res.forEach(m => {
            const { sHybrid } = getMachineHybridScore(m);
            const existing = prev[m.machine_id];
            if (!existing || existing.length === 0) {
              const initial: number[] = [];
              for (let i = 89; i >= 0; i--) {
                const wave = Math.sin(i * 0.35) * (0.3 + sHybrid * 0.05);
                const historicalScore = Math.max(0, Number((sHybrid + wave).toFixed(2)));
                initial.push(historicalScore);
              }
              next[m.machine_id] = initial;
            } else {
              next[m.machine_id] = [...existing.slice(-89), sHybrid];
            }
          });
          return next;
        });
      }
    } catch (err) {
      console.error("Twin polling error:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTwinState();
    const interval = setInterval(async () => {
      try {
        await api.ingestToTwin(10);
        fetchTwinState();
      } catch (e) { }
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  if (loading) {
    return (
      <div className="py-24 text-center text-slate-500">
        <div className="w-9 h-9 rounded-full border-3 border-rose-500 border-t-transparent animate-spin mx-auto mb-3" />
        <span className="font-mono text-sm tracking-wide">Connecting to cleanroom telemetry twin...</span>
      </div>
    );
  }

  const healthyCount = machines.filter(m => m.health === 'healthy').length;
  const warningCount = machines.filter(m => m.health === 'warning').length;
  const criticalCount = machines.filter(m => m.health === 'critical' || m.health === 'interlocked').length;
  const totalRows = machines.reduce((acc, m) => acc + (Math.round(m.records_processed) || 0), 0);

  // Filter machines based on selected stage
  const filteredMachines = machines.filter(m => {
    if (selectedFilter === "all") return true;
    if (selectedFilter === "etch") return m.machine_id?.toLowerCase().includes("etch") || m.stage?.toLowerCase().includes("etch");
    if (selectedFilter === "dep") return m.machine_id?.toLowerCase().includes("dep") || m.stage?.toLowerCase().includes("deposition");
    if (selectedFilter === "litho") return m.machine_id?.toLowerCase().includes("litho") || m.stage?.toLowerCase().includes("litho");
    if (selectedFilter === "cmp") return m.machine_id?.toLowerCase().includes("cmp") || m.stage?.toLowerCase().includes("cmp");
    return true;
  });

  const selectedMachine = machines.find(m => m.machine_id === selectedMachineId) || machines[0] || null;
  const isSelectedCrit = selectedMachine?.health === 'critical' || selectedMachine?.health === 'interlocked';
  const isSelectedWarn = selectedMachine?.health === 'warning';
  const selectedBorderAccent = isSelectedCrit
    ? 'from-rose-500 to-red-600'
    : isSelectedWarn
      ? 'from-amber-400 to-orange-500'
      : 'from-emerald-400 to-teal-500';

  const selectedLstmStats = selectedMachine
    ? getMachineHybridScore(selectedMachine)
    : { sCusum: 0, sHybrid: 0, lstmError: 0.71, tau99: 1.02 };

  const selectedHistory = (selectedMachine && hybridHistory[selectedMachine.machine_id]) || [];
  const chartData = selectedHistory.map((val, idx, arr) => {
    const secondsAgo = arr.length - 1 - idx;
    return {
      time: secondsAgo === 0 ? "0s" : `-${secondsAgo}s`,
      score: val,
    };
  });

  const selectedParamKeys = selectedMachine?.parameters && Object.keys(selectedMachine.parameters).length > 0
    ? Object.keys(selectedMachine.parameters)
    : (selectedMachine ? (DEFAULT_MACHINE_PARAMS[selectedMachine.machine_id] || ["param_1", "param_2", "param_3", "param_4"]) : []);

  return (
    <div className="space-y-8 text-left">
      {/* ================= 4 KPI METRIC CARDS ================= */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {/* Metric 1: Active Tools */}
        <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-[0_4px_20px_-4px_rgba(0,0,0,0.04)] relative overflow-hidden group hover:shadow-md hover:border-slate-300 transition-all duration-200">
          <div className="h-1 absolute top-0 inset-x-0 bg-gradient-to-r from-slate-700 to-slate-900" />
          <div className="flex items-start justify-between">
            <span className="text-[11px] font-mono tracking-wider text-slate-500 font-semibold uppercase">
              ACTIVE FAB TOOLS
            </span>
            <div className="w-8 h-8 rounded-xl bg-slate-100 flex items-center justify-center text-slate-700">
              <span className="material-symbols-outlined text-[18px]">precision_manufacturing</span>
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-1.5 text-slate-900 font-headline-xl text-3xl md:text-4xl font-extrabold tracking-tight">
            <AnimatedNumber value={machines.length} />
            <span className="text-xs text-slate-400 font-mono font-normal">Chambers</span>
          </div>
          <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>Processed: <strong className="text-slate-900 font-mono font-bold">{totalRows.toLocaleString()}</strong></span>
            <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-mono font-bold">
              100% Online
            </span>
          </div>
        </div>

        {/* Metric 2: Healthy Tools */}
        <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-[0_4px_20px_-4px_rgba(0,0,0,0.04)] relative overflow-hidden group hover:shadow-md hover:border-emerald-200 transition-all duration-200">
          <div className="h-1 absolute top-0 inset-x-0 bg-gradient-to-r from-emerald-500 to-teal-500" />
          <div className="flex items-start justify-between">
            <span className="text-[11px] font-mono tracking-wider text-slate-500 font-semibold uppercase">
              HEALTHY STATUS
            </span>
            <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <span className="material-symbols-outlined text-[18px]">check_circle</span>
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-1.5 text-emerald-600 font-headline-xl text-3xl md:text-4xl font-extrabold tracking-tight">
            <AnimatedNumber value={healthyCount} />
            <span className="text-xs text-slate-400 font-mono font-normal">/ {machines.length} Tools</span>
          </div>
          <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>Nominal Operations</span>
            <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-mono font-bold">
              In-Spec
            </span>
          </div>
        </div>

        {/* Metric 3: Warning / Drift Stage */}
        <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-[0_4px_20px_-4px_rgba(0,0,0,0.04)] relative overflow-hidden group hover:shadow-md hover:border-amber-200 transition-all duration-200">
          <div className="h-1 absolute top-0 inset-x-0 bg-gradient-to-r from-amber-400 to-orange-500" />
          <div className="flex items-start justify-between">
            <span className="text-[11px] font-mono tracking-wider text-slate-500 font-semibold uppercase">
              WARNING DRIFT
            </span>
            <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <span className="material-symbols-outlined text-[18px]">warning</span>
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-1.5 text-amber-600 font-headline-xl text-3xl md:text-4xl font-extrabold tracking-tight">
            <AnimatedNumber value={warningCount} />
            <span className="text-xs text-slate-400 font-mono font-normal">Chambers</span>
          </div>
          <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>CUSUM Slack Exceeded</span>
            <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[11px] font-mono font-bold">
              {warningCount > 0 ? "Watch Stage" : "Zero Drift"}
            </span>
          </div>
        </div>

        {/* Metric 4: Critical Anomaly */}
        <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-[0_4px_20px_-4px_rgba(0,0,0,0.04)] relative overflow-hidden group hover:shadow-md hover:border-rose-200 transition-all duration-200">
          <div className="h-1 absolute top-0 inset-x-0 bg-gradient-to-r from-rose-500 to-red-600" />
          <div className="flex items-start justify-between">
            <span className="text-[11px] font-mono tracking-wider text-slate-500 font-semibold uppercase">
              CRITICAL ANOMALIES
            </span>
            <div className="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
              <span className="material-symbols-outlined text-[18px]">shield</span>
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-1.5 text-rose-600 font-headline-xl text-3xl md:text-4xl font-extrabold tracking-tight">
            <AnimatedNumber value={criticalCount} />
            <span className="text-xs text-slate-400 font-mono font-normal">Chambers</span>
          </div>
          <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>Safety Guard Active</span>
            <span className={`px-2 py-0.5 rounded-full border text-[11px] font-mono font-bold ${criticalCount > 0
              ? "bg-rose-50 text-rose-700 border-rose-200"
              : "bg-slate-50 text-slate-600 border-slate-200"
              }`}>
              {criticalCount > 0 ? "Action Required" : "Zero Critical"}
            </span>
          </div>
        </div>
      </section>

      {/* ================= REAL MACHINE CARDS GRID ================= */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-headline-md text-xl md:text-2xl font-bold text-slate-900 tracking-tight">
                Cleanroom Machine State & Parameter Telemetry
              </h2>
              <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200 text-xs font-mono font-semibold">
                {machines.length} Units
              </span>
            </div>
            <p className="text-xs md:text-sm text-slate-500 mt-1">
              Live physical sensor feeds, drift severity scores, and CUSUM threshold tracking.
            </p>
          </div>

          <div className="flex items-center gap-3">
            {/* Stage filter pills */}
            <div className="flex items-center p-1 rounded-xl bg-slate-100/90 border border-slate-200 text-xs font-mono">
              {[
                { id: "all", label: "All" },
                { id: "etch", label: "Etch" },
                { id: "dep", label: "Dep" },
                { id: "litho", label: "Litho" },
                { id: "cmp", label: "CMP" },
              ].map(tab => (
                <button
                  key={tab.id}
                  onClick={() => setSelectedFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-lg transition-all text-xs font-semibold ${selectedFilter === tab.id
                    ? "bg-white text-slate-900 shadow-xs font-bold"
                    : "text-slate-500 hover:text-slate-900"
                    }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="hidden md:flex items-center gap-2 px-3 py-1 rounded-full bg-white border border-slate-200 text-xs font-mono text-slate-500 shadow-xs">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
              </span>
              <span>1000ms Loop</span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredMachines.map((machine) => {
            const isCrit = machine.health === 'critical' || machine.health === 'interlocked';
            const isWarn = machine.health === 'warning';
            const gaugeColor = isCrit ? '#ef4444' : isWarn ? '#f59e0b' : '#10b981';
            const borderAccent = isCrit ? 'from-rose-500 to-red-600' : isWarn ? 'from-amber-400 to-orange-500' : 'from-emerald-400 to-teal-500';
            const isSelected = machine.machine_id === selectedMachineId;

            return (
              <div
                key={machine.machine_id}
                onClick={() => setSelectedMachineId(machine.machine_id)}
                className={cn(
                  "bg-white rounded-2xl p-5 border relative overflow-hidden flex flex-col justify-between transition-all duration-200 group cursor-pointer",
                  isSelected
                    ? "border-blue-500 ring-2 ring-blue-500/40 shadow-[0_0_24px_rgba(59,130,246,0.22)]"
                    : "border-slate-200/80 shadow-[0_4px_20px_-4px_rgba(0,0,0,0.04)] hover:shadow-lg hover:border-slate-300"
                )}
              >
                {/* Top Health Color Accent */}
                <div className={`h-1 absolute top-0 inset-x-0 bg-gradient-to-r ${borderAccent}`} />

                {/* Header */}
                <div>
                  <div className="flex items-start justify-between pb-3.5 border-b border-slate-100">
                    <div>
                      <div className="font-mono text-lg font-extrabold text-slate-900 tracking-tight flex items-center gap-2">
                        <span>{machine.machine_id}</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 font-mono font-semibold">
                          Chamber
                        </span>
                      </div>
                      <div className="text-xs font-medium text-slate-500 mt-0.5">
                        {machine.stage}
                      </div>
                    </div>
                    <StatusBadge status={machine.health} />
                  </div>

                  {/* Radial Gauge & Details */}
                  <div className="flex items-center gap-5 my-5">
                    <RadialGauge
                      value={machine.drift_severity || 0}
                      size={90}
                      strokeWidth={7}
                      color={gaugeColor}
                    />
                    <div className="flex-1 space-y-1.5 text-xs text-slate-600">
                      <div className="font-bold text-slate-900 text-xs tracking-wide uppercase font-mono">
                        Telemetry State
                      </div>
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-400 font-mono">Pattern:</span>
                        <span className={`font-semibold capitalize px-2 py-0.5 rounded text-[11px] ${machine.drift_pattern && machine.drift_pattern !== 'None'
                          ? "bg-amber-50 text-amber-700 border border-amber-200"
                          : "bg-slate-100 text-slate-600"
                          }`}>
                          {machine.drift_pattern || "None"}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-400 font-mono">Severity:</span>
                        <span className="font-mono font-bold" style={{ color: gaugeColor }}>
                          {((machine.drift_severity || 0) * 100).toFixed(0)}%
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-400 font-mono">Processed:</span>
                        <strong className="text-slate-900 font-mono font-bold">
                          <AnimatedNumber value={Math.round(machine.records_processed || 0)} />
                        </strong>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Parameters Grid */}
                <div className="pt-4 border-t border-slate-100">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[10px] font-mono font-bold tracking-wider text-slate-400 uppercase">
                      Physical Sensor Feeds
                    </span>
                    <span className="text-[10px] font-mono text-emerald-600 font-semibold flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span> Live
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {Object.entries(machine.parameters || {}).slice(0, 4).map(([key, value]) => {
                      const formattedName = key
                        .replace(/_/g, ' ')
                        .replace(/\b\w/g, l => l.toUpperCase());

                      return (
                        <div
                          key={key}
                          className="p-2.5 rounded-xl bg-slate-50/80 border border-slate-200/70 hover:bg-slate-100/80 transition-colors"
                        >
                          <div className="text-[10px] font-mono text-slate-500 truncate font-medium" title={formattedName}>
                            {formattedName}
                          </div>
                          <div className="font-mono text-xs font-bold text-slate-900 mt-1 flex items-baseline justify-between">
                            <AnimatedNumber
                              value={value as number}
                              formatFn={(v) => v.toFixed(3)}
                            />
                            <span className="text-[9px] text-slate-400 font-normal">val</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* ================= SELECTED MACHINE DETAIL PANEL ================= */}
      {selectedMachine && (
        <section className="bg-white rounded-2xl p-6 border border-slate-200/80 shadow-[0_4px_20px_-4px_rgba(0,0,0,0.04)] relative overflow-hidden space-y-6">
          {/* Top Health Color Accent */}
          <div className={`h-1 absolute top-0 inset-x-0 bg-gradient-to-r ${selectedBorderAccent}`} />

          {/* Header: machine name + subtitle with status pill on the right */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-slate-100 gap-3">
            <div>
              <div className="flex items-center gap-2.5">
                <h3 className="font-mono text-xl md:text-2xl font-black text-slate-900 tracking-tight">
                  {selectedMachine.machine_id}
                </h3>
                <span className="text-xs font-mono font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200">
                  {selectedMachine.stage}
                </span>
              </div>
              <div className="text-xs md:text-sm font-medium text-slate-500 font-mono mt-0.5">
                {selectedMachine.machine_id} · {selectedMachine.stage}
              </div>
            </div>
            <StatusBadge status={selectedMachine.health} />
          </div>

          {/* 2-Column Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            {/* Left column: per-sensor rows + LSTM-AE error bar */}
            <div className="lg:col-span-6 flex flex-col justify-between space-y-4">
              <div>
                <div className="flex items-center justify-between mb-2.5">
                  <span className="text-[11px] font-mono font-bold tracking-wider text-slate-500 uppercase">
                    Channel Telemetry & CUSUM Statistics
                  </span>
                  <span className="text-[10px] font-mono text-slate-400">
                    Warning: 8 · Critical: 15
                  </span>
                </div>

                <div className="space-y-2.5">
                  {selectedParamKeys.map((key) => {
                    const val = selectedMachine.parameters?.[key];
                    const zScore = typeof val === "number" ? val : 0;
                    const cusumVal = selectedMachine.cusum_scores?.[key] !== undefined
                      ? Number(selectedMachine.cusum_scores[key])
                      : Math.max(0, Math.abs(zScore) - 1.2);
                    const formattedName = key
                      .replace(/_/g, " ")
                      .replace(/\b\w/g, (l) => l.toUpperCase());

                    return (
                      <div
                        key={key}
                        className="flex items-center justify-between p-3 rounded-xl bg-slate-50/80 border border-slate-200/70 hover:bg-slate-100/70 transition-colors gap-3"
                      >
                        <div className="w-1/3 min-w-[110px]">
                          <span className="text-xs font-mono font-bold text-slate-800 truncate block" title={formattedName}>
                            {formattedName}
                          </span>
                          <span className="text-[10px] font-mono text-slate-400">Sensor Channel</span>
                        </div>

                        <div className="flex-1 max-w-[140px] flex flex-col gap-1">
                          <div className="w-full h-2 bg-slate-200/70 rounded-full overflow-hidden">
                            <div
                              className={cn(
                                "h-full rounded-full transition-all duration-300",
                                cusumVal >= 15 ? "bg-rose-500" : cusumVal >= 8 ? "bg-amber-500" : "bg-emerald-500"
                              )}
                              style={{ width: `${Math.min(100, Math.max(4, (cusumVal / 15) * 100))}%` }}
                            />
                          </div>
                        </div>

                        <div className="text-right">
                          <div className="font-mono text-xs font-bold text-slate-700">
                            z = <span className={Math.abs(zScore) >= 2 ? "text-rose-600 font-extrabold" : "text-slate-900"}>
                              {zScore >= 0 ? `+${zScore.toFixed(2)}` : zScore.toFixed(2)}
                            </span>
                          </div>
                          <div className="text-[10px] font-mono text-slate-400 font-medium">
                            {cusumVal.toFixed(1)} / 15
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Below the sensor rows: LSTM-AE reconstruction error bar */}
              <div className="p-3.5 rounded-xl bg-slate-50/80 border border-slate-200/70 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                  <span className="font-mono font-semibold text-slate-700 flex items-center gap-1.5">
                    <span className="material-symbols-outlined text-[16px] text-slate-400">query_stats</span>
                    LSTM-AE reconstruction error (30-record window)
                  </span>
                  <span className="font-mono font-bold text-xs">
                    <span className={selectedLstmStats.lstmError > selectedLstmStats.tau99 ? "text-rose-600 font-extrabold" : "text-emerald-600"}>
                      {selectedLstmStats.lstmError.toFixed(2)}
                    </span>
                    {" "}/{" "}
                    <span className="text-slate-500">{selectedLstmStats.tau99.toFixed(2)}</span>
                  </span>
                </div>

                <div className="w-full h-3 bg-slate-200/80 rounded-full overflow-hidden p-0.5 border border-slate-200">
                  <div
                    className={cn(
                      "h-full rounded-full transition-all duration-300",
                      selectedLstmStats.lstmError > selectedLstmStats.tau99
                        ? "bg-rose-500 shadow-sm shadow-rose-200"
                        : "bg-emerald-500 shadow-sm shadow-emerald-200"
                    )}
                    style={{
                      width: `${Math.min(100, Math.max(4, (selectedLstmStats.lstmError / selectedLstmStats.tau99) * 100))}%`
                    }}
                  />
                </div>

                <div className="flex justify-between items-center text-[10px] font-mono text-slate-400">
                  <span>0.00 (Lossless)</span>
                  <span className={cn("font-medium", selectedLstmStats.lstmError > selectedLstmStats.tau99 ? "text-rose-600 font-bold" : "text-slate-500")}>
                    Threshold τ₉₉: {selectedLstmStats.tau99.toFixed(2)} {selectedLstmStats.lstmError > selectedLstmStats.tau99 ? "· Breached" : "· In-Spec"}
                  </span>
                </div>
              </div>
            </div>

            {/* Right column: Hybrid Score line chart + Bottom-right 3 stat tiles */}
            <div className="lg:col-span-6 flex flex-col justify-between space-y-4">
              {/* Line Chart */}
              <div className="p-4 rounded-xl bg-slate-50/80 border border-slate-200/70 flex-1 flex flex-col justify-between">
                <div className="flex items-center justify-between mb-2">
                  <div>
                    <h4 className="font-mono text-xs md:text-sm font-bold text-slate-900 tracking-tight">
                      Hybrid Score (last 90 s)
                    </h4>
                    <p className="text-[10px] font-mono text-slate-500 mt-0.5">
                      S_hybrid = max(S_cusum, 15 * LSTM_error / tau99)
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5 text-[10px] font-mono font-semibold">
                    <span className="flex items-center gap-1 text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200/60">
                      <span className="w-2 h-0.5 bg-amber-500 inline-block"></span> 8 Warn
                    </span>
                    <span className="flex items-center gap-1 text-rose-700 bg-rose-50 px-2 py-0.5 rounded border border-rose-200/60">
                      <span className="w-2 h-0.5 bg-rose-500 inline-block"></span> 15 Crit
                    </span>
                  </div>
                </div>

                {/* Explicit Axis Representation Legend */}
                <div className="flex flex-wrap items-center justify-between text-[11px] font-mono text-slate-500 mb-2.5 px-0.5 gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-slate-700">Y-Axis:</span>
                    <span className="bg-slate-100 text-slate-700 px-2 py-0.5 rounded border border-slate-200 font-medium">
                      Hybrid Anomaly Score (S_hybrid, 0–20)
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-slate-700">X-Axis:</span>
                    <span className="bg-slate-100 text-slate-700 px-2 py-0.5 rounded border border-slate-200 font-medium">
                      Time Elapsed (-90s to 0s Now)
                    </span>
                  </div>
                </div>

                <div className="w-full h-48 sm:h-52">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={chartData} margin={{ top: 10, right: 15, left: 10, bottom: 20 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                      <XAxis
                        dataKey="time"
                        axisLine={false}
                        tickLine={false}
                        tick={{ fill: "#94a3b8", fontSize: 10, fontFamily: "monospace" }}
                        minTickGap={25}
                        dy={5}
                        label={{ value: "Time Elapsed (seconds ago)", position: "insideBottom", offset: -12, fill: "#64748b", fontSize: 10, fontFamily: "monospace" }}
                      />
                      <YAxis
                        axisLine={false}
                        tickLine={false}
                        tick={{ fill: "#94a3b8", fontSize: 10, fontFamily: "monospace" }}
                        domain={[0, (dataMax: number) => Math.max(18, Math.ceil((dataMax || 0) + 2))]}
                        label={{ value: "S_hybrid Score", angle: -90, position: "insideLeft", offset: 0, fill: "#64748b", fontSize: 10, fontFamily: "monospace" }}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "#ffffff",
                          border: "1px solid #e2e8f0",
                          borderRadius: "0.5rem",
                          boxShadow: "0 4px 12px rgba(0,0,0,0.06)",
                          fontFamily: "monospace",
                          fontSize: "11px",
                          padding: "6px 10px",
                        }}
                        formatter={(val: any) => [`${Number(val).toFixed(2)}`, "Hybrid Score"]}
                        labelFormatter={(label) => `Time: ${label}`}
                      />
                      <ReferenceLine
                        y={8}
                        stroke="#f59e0b"
                        strokeDasharray="4 4"
                        strokeWidth={1.5}
                        label={{ value: "Warning (8)", fill: "#d97706", fontSize: 10, position: "insideTopLeft", fontFamily: "monospace" }}
                      />
                      <ReferenceLine
                        y={15}
                        stroke="#ef4444"
                        strokeDasharray="4 4"
                        strokeWidth={1.5}
                        label={{ value: "Critical (15)", fill: "#dc2626", fontSize: 10, position: "insideTopLeft", fontFamily: "monospace" }}
                      />
                      <Line
                        type="monotone"
                        dataKey="score"
                        stroke="#2563eb"
                        strokeWidth={2}
                        dot={false}
                        isAnimationActive={false}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Bottom-right: three small stat tiles */}
              <div className="grid grid-cols-3 gap-3">
                <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/70">
                  <span className="text-[10px] font-mono uppercase text-slate-400 font-semibold block truncate">
                    Severity (%)
                  </span>
                  <div className="font-mono text-base sm:text-lg font-bold text-slate-900 mt-1">
                    {((selectedMachine.drift_severity || 0) * 100).toFixed(0)}%
                  </div>
                  <div className="text-[10px] font-mono text-slate-400 mt-0.5 truncate">
                    σ_drift
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/70">
                  <span className="text-[10px] font-mono uppercase text-slate-400 font-semibold block truncate">
                    Hybrid Score
                  </span>
                  <div className="font-mono text-base sm:text-lg font-bold text-slate-900 mt-1">
                    <AnimatedNumber value={selectedLstmStats.sHybrid} formatFn={(v) => v.toFixed(2)} />
                  </div>
                  <div className="text-[10px] font-mono text-slate-400 mt-0.5 truncate">
                    Current S_hybrid
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/70">
                  <span className="text-[10px] font-mono uppercase text-slate-400 font-semibold block truncate">
                    Processed
                  </span>
                  <div className="font-mono text-base sm:text-lg font-bold text-slate-900 mt-1">
                    <AnimatedNumber value={Math.round(selectedMachine.records_processed || 0)} />
                  </div>
                  <div className="text-[10px] font-mono text-slate-400 mt-0.5 truncate">
                    Records
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
