const DIM = "#7dd3fc";
const DIM_LIGHT = "rgba(125,211,252,0.65)";

function Tick({ x, y, size }: { x: number; y: number; size: number }) {
  return (
    <line
      x1={x - size}
      y1={y + size}
      x2={x + size}
      y2={y - size}
      stroke={DIM}
      strokeWidth={1.4}
      vectorEffect="non-scaling-stroke"
    />
  );
}

export function DimH({ x1, x2, y, fs, label, light }: { x1: number; x2: number; y: number; fs: number; label: string; light?: boolean }) {
  const color = light ? DIM_LIGHT : DIM;
  const fits = Math.abs(x2 - x1) > fs * label.length * 0.55;
  return (
    <g pointerEvents="none">
      <line x1={x1} y1={y} x2={x2} y2={y} stroke={color} strokeWidth={1} vectorEffect="non-scaling-stroke" />
      <Tick x={x1} y={y} size={fs * 0.3} />
      <Tick x={x2} y={y} size={fs * 0.3} />
      {fits && (
        <text x={(x1 + x2) / 2} y={y - fs * 0.35} fontSize={fs} fill={color} textAnchor="middle">
          {label}
        </text>
      )}
    </g>
  );
}

export function DimV({ y1, y2, x, fs, label, light }: { y1: number; y2: number; x: number; fs: number; label: string; light?: boolean }) {
  const color = light ? DIM_LIGHT : DIM;
  const cy = (y1 + y2) / 2;
  const tx = light ? x + fs * 1.05 : x - fs * 0.35;
  const fits = Math.abs(y2 - y1) > fs * label.length * 0.55;
  return (
    <g pointerEvents="none">
      <line x1={x} y1={y1} x2={x} y2={y2} stroke={color} strokeWidth={1} vectorEffect="non-scaling-stroke" />
      <Tick x={x} y={y1} size={fs * 0.3} />
      <Tick x={x} y={y2} size={fs * 0.3} />
      {fits && (
        <text x={tx} y={cy} fontSize={fs} fill={color} textAnchor="middle" transform={`rotate(-90 ${tx} ${cy})`}>
          {label}
        </text>
      )}
    </g>
  );
}
