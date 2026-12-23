// Hourly chart: real shadcn chart (ChartContainer + recharts), lazy-loaded.
// Condition icon + temperature are integrated into the x-axis ticks
// (every 2 hours) instead of a separate scrolling card strip.
import { Area, Bar, CartesianGrid, ComposedChart, ReferenceLine, XAxis, YAxis } from 'recharts';
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart';
import { WeatherIcon } from '@/components/icons';
import { weatherCodeInfo, type IconKind, type Units } from '@/lib/weather';

export interface HourlyPoint {
  time: string;
  label: string;
  tempF: number | null;
  feelsF: number | null;
  precipProb: number | null;
  weatherCode: number | null;
  isDay: boolean;
}

interface ChartPoint {
  label: string;
  shortLabel: string;
  temp: number | null;
  feels: number | null;
  precip: number;
  condition: string;
  icon: IconKind;
  isNow: boolean;
}

const chartConfig = {
  temp: { label: 'Temperature', theme: { light: '#0284c7', dark: '#38bdf8' } },
  feels: { label: 'Feels like', theme: { light: '#7c3aed', dark: '#a78bfa' } },
  precip: { label: 'Precip chance', theme: { light: '#2563eb', dark: '#60a5fa' } },
} satisfies ChartConfig;

/** "11 AM" -> "11a" so 12 ticks fit a phone without colliding. */
function shortHour(label: string): string {
  const m = label.match(/^(\d{1,2})\s*(AM|PM)$/i);
  return m ? `${m[1]}${m[2][0].toLowerCase()}` : label;
}

/** X-axis tick: temperature, condition icon, hour. Aligned by recharts
 *  to the data point, so it tracks the axis at every width. */
function HourTick(props: {
  x?: number;
  y?: number;
  payload?: { value?: string; index?: number };
  data?: ChartPoint[];
}) {
  const { x = 0, y = 0, payload, data = [] } = props;
  const point =
    (typeof payload?.index === 'number' ? data[payload.index] : undefined) ??
    data.find((d) => d.label === payload?.value);
  if (!point) return null;
  const accent = point.isNow;
  return (
    <g transform={`translate(${x},${y})`}>
      <text
        x={0}
        y={12}
        textAnchor="middle"
        fontSize={11}
        fontWeight={700}
        style={{ fill: accent ? 'var(--color-temp)' : 'var(--foreground)' }}
      >
        {point.temp == null ? '--' : `${point.temp}°`}
      </text>
      <g transform="translate(-9,16)" style={{ color: 'var(--sky)' }}>
        <WeatherIcon kind={point.icon} size={18} />
      </g>
      <text
        x={0}
        y={48}
        textAnchor="middle"
        fontSize={10.5}
        fontWeight={accent ? 700 : 500}
        style={{ fill: accent ? 'var(--color-temp)' : 'var(--muted-foreground)' }}
      >
        {point.isNow ? 'Now' : point.shortLabel}
      </text>
    </g>
  );
}

export default function HourlyChart({ hours, units }: { hours: HourlyPoint[]; units: Units }) {
  const metric = units === 'metric';
  const temp = (f: number | null) => (f == null ? null : Math.round(metric ? ((f - 32) * 5) / 9 : f));
  const data: ChartPoint[] = hours.map((h) => {
    const info = weatherCodeInfo(h.weatherCode ?? 0, h.isDay);
    return {
      label: h.label,
      shortLabel: shortHour(h.label),
      temp: temp(h.tempF),
      feels: temp(h.feelsF),
      precip: h.precipProb == null ? 0 : Math.round(h.precipProb),
      condition: info.label,
      icon: info.icon,
      isNow: h.label === 'Now',
    };
  });
  const tempUnit = metric ? '°C' : '°F';
  const hasNow = data.some((d) => d.isNow);
  return (
    <ChartContainer config={chartConfig} className="mt-2.5 aspect-auto h-[264px] w-full">
      <ComposedChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
        <defs>
          <linearGradient id="nwHourlyFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-temp)" stopOpacity={0.35} />
            <stop offset="100%" stopColor="var(--color-temp)" stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} strokeDasharray="3 3" />
        <XAxis
          dataKey="label"
          tickLine={false}
          axisLine={false}
          interval={1}
          height={56}
          tickMargin={2}
          tick={<HourTick data={data} />}
        />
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
        {hasNow && (
          <ReferenceLine
            yAxisId="temp"
            x="Now"
            stroke="var(--color-temp)"
            strokeDasharray="3 3"
            strokeOpacity={0.7}
          />
        )}
      </ComposedChart>
    </ChartContainer>
  );
}
