// Historical chart: real shadcn chart (ChartContainer + recharts).
// Lazy-loaded from App so recharts stays out of the initial bundle.
import { Area, Bar, CartesianGrid, ComposedChart, XAxis, YAxis } from 'recharts';
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart';
import type { Units } from '@/lib/weather';

export interface HistoryDayPoint {
  date: string;
  tmaxF: number | null;
  tminF: number | null;
  precipIn: number | null;
  snowfallIn: number | null;
}

const chartConfig = {
  high: { label: 'High', theme: { light: '#d97706', dark: '#fbbf24' } },
  low: { label: 'Low', theme: { light: '#0284c7', dark: '#38bdf8' } },
  precip: { label: 'Precipitation', theme: { light: '#6366f1', dark: '#818cf8' } },
} satisfies ChartConfig;

export default function HistoryChart({ days, units }: { days: HistoryDayPoint[]; units: Units }) {
  const metric = units === 'metric';
  const temp = (f: number | null) => (f == null ? null : Math.round(metric ? ((f - 32) * 5) / 9 : f));
  const precip = (inch: number | null) =>
    inch == null ? 0 : Math.round((metric ? inch * 25.4 : inch) * 100) / 100;
  const data = days.map((d) => ({
    date: d.date,
    label: d.date.slice(5),
    high: temp(d.tmaxF),
    low: temp(d.tminF),
    precip: precip(d.precipIn),
    snow: precip(d.snowfallIn),
  }));
  const tempUnit = metric ? '°C' : '°F';
  const precipUnit = metric ? 'mm' : 'in';
  return (
    <ChartContainer config={chartConfig} className="aspect-auto h-[280px] w-full">
      <ComposedChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
        <defs>
          <linearGradient id="nwHighFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-high)" stopOpacity={0.35} />
            <stop offset="100%" stopColor="var(--color-high)" stopOpacity={0.02} />
          </linearGradient>
          <linearGradient id="nwLowFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-low)" stopOpacity={0.3} />
            <stop offset="100%" stopColor="var(--color-low)" stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} strokeDasharray="3 3" />
        <XAxis dataKey="label" tickLine={false} axisLine={false} minTickGap={40} tickMargin={8} />
        <YAxis
          yAxisId="temp"
          tickLine={false}
          axisLine={false}
          width={44}
          tickFormatter={(v: number) => `${v}${tempUnit}`}
          domain={['dataMin - 5', 'dataMax + 5']}
        />
        <YAxis yAxisId="precip" orientation="right" hide domain={[0, Math.max(metric ? 12 : 0.5, Math.max(...data.map((d) => d.precip)) * 1.8)]} />
        <ChartTooltip
          content={
            <ChartTooltipContent
              labelFormatter={(_, payload) => payload?.[0]?.payload?.date ?? ''}
              formatter={(value, name, item) => {
                if (name === 'precip') {
                  const snow = (item?.payload?.snow as number) ?? 0;
                  return [
                    `${value} ${precipUnit}${snow > 0 ? ` (snow ${snow} ${precipUnit})` : ''}`,
                    'Precipitation',
                  ];
                }
                return [`${value}${tempUnit}`, name === 'high' ? 'High' : 'Low'];
              }}
            />
          }
        />
        <ChartLegend content={<ChartLegendContent />} />
        <Bar yAxisId="precip" dataKey="precip" fill="var(--color-precip)" opacity={0.55} radius={[2, 2, 0, 0]} />
        <Area
          yAxisId="temp"
          type="monotone"
          dataKey="high"
          stroke="var(--color-high)"
          fill="url(#nwHighFill)"
          strokeWidth={2}
          dot={false}
          connectNulls
        />
        <Area
          yAxisId="temp"
          type="monotone"
          dataKey="low"
          stroke="var(--color-low)"
          fill="url(#nwLowFill)"
          strokeWidth={2}
          dot={false}
          connectNulls
        />
      </ComposedChart>
    </ChartContainer>
  );
}
