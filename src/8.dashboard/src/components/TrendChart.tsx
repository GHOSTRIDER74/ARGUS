import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine } from 'recharts';

interface TrendChartProps {
  data: any[];
  xKey?: string;
  yKey: string;
  color?: string;
  target?: number;
  upperLimit?: number;
  lowerLimit?: number;
  height?: number | string;
  valueFormatter?: (value: number) => string;
  xLabel?: string;
  yLabel?: string;
}

export function TrendChart({ 
  data, 
  xKey = "index", 
  yKey, 
  color = "var(--accent-primary)",
  target,
  upperLimit,
  lowerLimit,
  height = 300,
  valueFormatter,
  xLabel,
  yLabel
}: TrendChartProps) {
  
  if (!data || data.length === 0) {
    return (
      <div className="empty-state" style={{ height }}>
        <div className="empty-state-icon">📈</div>
        <div>No telemetry data available</div>
      </div>
    );
  }

  const derivedXLabel = xLabel || (xKey === "step" ? "Simulation Step (PCB / Electronic Units)" : xKey === "index" ? "PCB / Electronic Unit Index" : xKey.replace(/_/g, " "));
  const derivedYLabel = yLabel || yKey.replace(/_/g, " ").replace(/\b\w/g, l => l.toUpperCase());

  return (
    <div style={{ width: '100%', overflow: 'hidden' }}>
      {/* Explicit Axis Representation Legend */}
      <div className="flex flex-wrap items-center justify-between text-[11px] font-mono text-slate-500 mb-2.5 px-1 gap-2">
        <div className="flex items-center gap-1.5">
          <span className="font-semibold text-slate-700">Y-Axis:</span>
          <span className="bg-slate-100 text-slate-700 px-2 py-0.5 rounded border border-slate-200 font-medium">
            {derivedYLabel}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="font-semibold text-slate-700">X-Axis:</span>
          <span className="bg-slate-100 text-slate-700 px-2 py-0.5 rounded border border-slate-200 font-medium">
            {derivedXLabel}
          </span>
        </div>
      </div>

      <div style={{ width: '100%', height }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 10, right: 25, left: 10, bottom: 20 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border-light)" />
            <XAxis 
              dataKey={xKey} 
              axisLine={false} 
              tickLine={false}
              tick={{ fill: 'var(--text-muted)', fontSize: 10, fontFamily: 'var(--font-mono)' }}
              dy={5}
              minTickGap={30}
              label={{ value: derivedXLabel, position: 'insideBottom', offset: -12, fill: 'var(--text-muted)', fontSize: 10, fontFamily: 'var(--font-mono)' }}
            />
            <YAxis 
              axisLine={false} 
              tickLine={false}
              tick={{ fill: 'var(--text-muted)', fontSize: 10, fontFamily: 'var(--font-mono)' }}
              domain={['auto', 'auto']}
              label={{ value: derivedYLabel, angle: -90, position: 'insideLeft', offset: 0, fill: 'var(--text-muted)', fontSize: 10, fontFamily: 'var(--font-mono)' }}
            />
            <Tooltip 
              formatter={(val: any) => [
                valueFormatter ? valueFormatter(Number(val)) : val,
                derivedYLabel
              ]}
              labelFormatter={(label) => `${derivedXLabel}: ${label}`}
              contentStyle={{ 
                backgroundColor: 'var(--bg-surface)',
                border: '1px solid var(--border-medium)',
                borderRadius: 'var(--radius-md)',
                boxShadow: 'var(--shadow-md)',
                fontFamily: 'var(--font-mono)',
                fontSize: '12px'
              }}
              itemStyle={{ color: 'var(--text-primary)' }}
            />
            
            {target !== undefined && (
              <ReferenceLine y={target} stroke="var(--status-healthy)" strokeDasharray="3 3" />
            )}
            {upperLimit !== undefined && (
              <ReferenceLine y={upperLimit} stroke="var(--status-critical)" strokeDasharray="3 3" />
            )}
            {lowerLimit !== undefined && (
              <ReferenceLine y={lowerLimit} stroke="var(--status-critical)" strokeDasharray="3 3" />
            )}
            
            <Line 
              type="monotone" 
              dataKey={yKey} 
              stroke={color} 
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4, strokeWidth: 0, fill: color }}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
