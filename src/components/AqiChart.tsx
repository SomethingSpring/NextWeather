// US AQI next-24h mini chart: shadcn chart (ChartContainer + recharts).
import { Area, CartesianGrid, ComposedChart, ReferenceLine, XAxis, YAxis } from 'recharts';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart';

const chartConfig = {
  aqi: { label: 'US AQI', theme: { light: '#d97706', dark: '#fbbf24' } },
} satisfies ChartConfig;

export default function AqiChart({ points }: { points: Array<{ label: string; aqi: number | null }> }) {
  return (
    <ChartContainer config={chartConfig} className="aspect-auto h-[180px] w-full">
      <ComposedChart data={points} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
        <defs>
          <linearGradient id="nwAqiFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-aqi)" stopOpacity={0.35} />
            <stop offset="100%" stopColor="var(--color-aqi)" stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} strokeDasharray="3 3" />
        <XAxis dataKey="label" tickLine={false} axisLine={false} minTickGap={40} tickMargin={8} />
        <YAxis tickLine={false} axisLine={false} width={36} domain={[0, 'dataMax + 20']} />
        <ReferenceLine y={50} stroke="#22c55e" strokeDasharray="4 3" strokeOpacity={0.7} />
        <ReferenceLine y={100} stroke="#f59e0b" strokeDasharray="4 3" strokeOpacity={0.7} />
        <ChartTooltip content={<ChartTooltipContent formatter={(value) => [value, 'US AQI']} />} />
        <Area
          type="monotone"
          dataKey="aqi"
          stroke="var(--color-aqi)"
          fill="url(#nwAqiFill)"
          strokeWidth={2.5}
          dot={false}
          connectNulls
        />
      </ComposedChart>
    </ChartContainer>
  );
}
