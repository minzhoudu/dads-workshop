/** Dimension line colours: main and secondary (chain) dimensions. */
export interface DimColors {
  main: string;
  light: string;
}

export const SCREEN_DIMS: DimColors = { main: "#7dd3fc", light: "rgba(125,211,252,0.65)" };
export const PAPER_DIMS: DimColors = { main: "#111827", light: "#4b5563" };

function Tick({ x, y, size, color }: { x: number; y: number; size: number; color: string }) {
  return (
    <line
      x1={x - size}
      y1={y + size}
      x2={x + size}
      y2={y - size}
      stroke={color}
      strokeWidth={1.4}
      vectorEffect="non-scaling-stroke"
    />
  );
}

interface DimProps {
  fs: number;
  label: string;
  light?: boolean;
  colors?: DimColors;
}

export function DimH({ x1, x2, y, fs, label, light, colors = SCREEN_DIMS }: DimProps & { x1: number; x2: number; y: number }) {
  const color = light ? colors.light : colors.main;
  const fits = Math.abs(x2 - x1) > fs * label.length * 0.55;
  return (
    <g pointerEvents="none">
      <line x1={x1} y1={y} x2={x2} y2={y} stroke={color} strokeWidth={1} vectorEffect="non-scaling-stroke" />
      <Tick x={x1} y={y} size={fs * 0.3} color={color} />
      <Tick x={x2} y={y} size={fs * 0.3} color={color} />
      {fits && (
        <text x={(x1 + x2) / 2} y={y - fs * 0.35} fontSize={fs} fill={color} textAnchor="middle">
          {label}
        </text>
      )}
    </g>
  );
}

export function DimV({ y1, y2, x, fs, label, light, colors = SCREEN_DIMS }: DimProps & { y1: number; y2: number; x: number }) {
  const color = light ? colors.light : colors.main;
  const cy = (y1 + y2) / 2;
  const tx = light ? x + fs * 1.05 : x - fs * 0.35;
  const fits = Math.abs(y2 - y1) > fs * label.length * 0.55;
  return (
    <g pointerEvents="none">
      <line x1={x} y1={y1} x2={x} y2={y2} stroke={color} strokeWidth={1} vectorEffect="non-scaling-stroke" />
      <Tick x={x} y={y1} size={fs * 0.3} color={color} />
      <Tick x={x} y={y2} size={fs * 0.3} color={color} />
      {fits && (
        <text x={tx} y={cy} fontSize={fs} fill={color} textAnchor="middle" transform={`rotate(-90 ${tx} ${cy})`}>
          {label}
        </text>
      )}
    </g>
  );
}
