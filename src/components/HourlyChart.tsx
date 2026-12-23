// Hourly chart: real shadcn chart (ChartContainer + recharts), lazy-loaded.
import { Area, Bar, CartesianGrid, ComposedChart, XAxis, YAxis } from 'recharts';
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart';
import { weatherCodeInfo, type Units } from '@/lib/weather';

export interface HourlyPoint {
  time: string;
  label: string;
  tempF: number | null;
  feelsF: number | null;
  precipProb: number | null;
  weatherCode: number | null;
  isDay: boolean;
}

const chartConfig = {
  temp: { label: 'Temperature', theme: { light: '#0284c7', dark: '#38bdf8' } },
  feels: { label: 'Feels like', theme: { light: '#7c3aed', dark: '#a78bfa' } },
  precip: { label: 'Precip chance', theme: { light: '#2563eb', dark: '#60a5fa' } },
} satisfies ChartConfig;

export default function HourlyChart({ hours, units }: { hours: HourlyPoint[]; units: Units }) {
  const metric = units === 'metric';
  const temp = (f: number | null) => (f == null ? null : Math.round(metric ? ((f - 32) * 5) / 9 : f));
  const data = hours.map((h) => ({
    label: h.label,
    temp: temp(h.tempF),
    feels: temp(h.feelsF),
    precip: h.precipProb == null ? 0 : Math.round(h.precipProb),
    condition: weatherCodeInfo(h.weatherCode ?? 0, h.isDay).label,
  }));
  const tempUnit = metric ? '°C' : '°F';
  return (
    <ChartContainer config={chartConfig} className="mt-2.5 aspect-auto h-[220px] w-full">
      <ComposedChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
        <defs>
          <linearGradient id="nwHourlyFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-temp)" stopOpacity={0.35} />
            <stop offset="100%" stopColor="var(--color-temp)" stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} strokeDasharray="3 3" />
        <XAxis dataKey="label" tickLine={false} axisLine={false} minTickGap={36} tickMargin={8} />
        <YAxis
          yAxisId="temp"
          tickLine={false}
          axisLine={false}
          width={44}
          tickFormatter={(v: number) => `${v}${tempUnit}`}
          domain={['dataMin - 4', 'dataMax + 4']}
        />
        <YAxis yAxisId="precip" orientation="right" hide domain={[0, 100]} />
        <ChartTooltip
          content={
            <ChartTooltipContent
              labelFormatter={(label, payload) => {
                const cond = payload?.[0]?.payload?.condition;
                return cond ? `${label} · ${cond}` : label;
              }}
              formatter={(value, name) => [
                name === 'precip' ? `${value}%` : `${value}${tempUnit}`,
                name === 'temp' ? 'Temperature' : name === 'feels' ? 'Feels like' : 'Precip chance',
              ]}
            />
          }
        />
        <ChartLegend content={<ChartLegendContent />} />
        <Bar yAxisId="precip" dataKey="precip" fill="var(--color-precip)" opacity={0.45} radius={[2, 2, 0, 0]} />
        <Area
          yAxisId="temp"
          type="monotone"
          dataKey="temp"
          stroke="var(--color-temp)"
          fill="url(#nwHourlyFill)"
          strokeWidth={2.5}
          dot={false}
          connectNulls
        />
        <Area
          yAxisId="temp"
          type="monotone"
          dataKey="feels"
          stroke="var(--color-feels)"
          fill="none"
          strokeWidth={1.5}
          strokeDasharray="4 3"
          dot={false}
          connectNulls
        />
      </ComposedChart>
    </ChartContainer>
  );
}
