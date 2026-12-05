import React, { useState } from 'react';

const GRAPH_COLORS = ['#ff5a1f', '#0284c7', '#059669', '#7c3aed'];

/** Safe recursive-descent math parser for plotting y = f(x) without eval. */
export function evalMathExpr(expr: string, xVal: number): number {
  const src = expr
    .replace(/\s+/g, '')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/[−–]/g, '-')
    .replace(/(\d)(x|\()/gi, '$1*$2')
    .replace(/(x|\))(\d|\(|x)/gi, '$1*$2');

  let pos = 0;

  const peek = () => src[pos] || '';
  const consume = (ch?: string) => {
    if (ch && src[pos] !== ch) return false;
    pos += 1;
    return true;
  };

  function parseExpr(): number {
    let left = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = src[pos++];
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number {
    let left = parsePower();
    while (peek() === '*' || peek() === '/') {
      const op = src[pos++];
      const right = parsePower();
      left = op === '*' ? left * right : left / right;
    }
    return left;
  }

  function parsePower(): number {
    const base = parseUnary();
    if (peek() === '^') {
      pos += 1;
      const exp = parsePower();
      return Math.pow(base, exp);
    }
    return base;
  }

  function parseUnary(): number {
    if (peek() === '-') { pos += 1; return -parseUnary(); }
    if (peek() === '+') { pos += 1; return parseUnary(); }
    return parsePrimary();
  }

  function parsePrimary(): number {
    if (consume('(')) {
      const val = parseExpr();
      consume(')');
      return val;
    }
    const numMatch = src.slice(pos).match(/^\d+(?:\.\d+)?/);
    if (numMatch) {
      pos += numMatch[0].length;
      return Number(numMatch[0]);
    }
    const idMatch = src.slice(pos).match(/^[a-zA-Z]+/);
    if (idMatch) {
      const id = idMatch[0].toLowerCase();
      pos += idMatch[0].length;
      if (id === 'x') return xVal;
      if (id === 'pi') return Math.PI;
      if (id === 'e') return Math.E;
      if (consume('(')) {
        const arg = parseExpr();
        consume(')');
        if (id === 'sin') return Math.sin(arg);
        if (id === 'cos') return Math.cos(arg);
        if (id === 'tan') return Math.tan(arg);
        if (id === 'sqrt') return Math.sqrt(arg);
        if (id === 'abs') return Math.abs(arg);
        if (id === 'log') return Math.log10(arg);
        if (id === 'ln') return Math.log(arg);
        if (id === 'exp') return Math.exp(arg);
      }
    }
    return NaN;
  }

  const out = parseExpr();
  return pos === src.length ? out : NaN;
}

interface GraphSpec {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  fns: { expr: string; label: string }[];
  points: { x: number; y: number; label: string }[];
}

function parseGraphSpec(raw: string): GraphSpec {
  let xMin = -5, xMax = 5, yMin = -5, yMax = 10;
  const fns: { expr: string; label: string }[] = [];
  const points: { x: number; y: number; label: string }[] = [];

  for (const rawLine of raw.split('\n')) {
    const line = rawLine.trim();
    if (!line || /^\[GRAPH\]$/i.test(line)) continue;

    const rangeX = line.match(/x:\s*(-?\d+(?:\.\d+)?)\s*\.\.\s*(-?\d+(?:\.\d+)?)/i);
    if (rangeX) {
      xMin = Number(rangeX[1]);
      xMax = Number(rangeX[2]);
    }
    const rangeY = line.match(/y:\s*(-?\d+(?:\.\d+)?)\s*\.\.\s*(-?\d+(?:\.\d+)?)/i);
    if (rangeY) {
      yMin = Number(rangeY[1]);
      yMax = Number(rangeY[2]);
    }

    const fnMatch = line.match(/^fn:\s*(.+)$/i);
    if (fnMatch) {
      const [exprPart, labelPart] = fnMatch[1].split('|').map((s) => s.trim());
      const cleanExpr = exprPart.replace(/^y\s*=\s*/i, '');
      if (cleanExpr) fns.push({ expr: cleanExpr, label: labelPart || `y = ${cleanExpr}` });
      continue;
    }

    const ptMatch = line.match(/^point:\s*\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)(?:\s*\|\s*(.+))?$/i);
    if (ptMatch) {
      points.push({
        x: Number(ptMatch[1]),
        y: Number(ptMatch[2]),
        label: (ptMatch[3] || `(${ptMatch[1]}, ${ptMatch[2]})`).trim(),
      });
    }
  }

  if (xMax <= xMin) { xMin = -5; xMax = 5; }
  if (yMax <= yMin) { yMin = -5; yMax = 10; }
  return { xMin, xMax, yMin, yMax, fns, points };
}

function MathGraphSvg({ raw, paper }: { raw: string; paper: boolean }) {
  const spec = parseGraphSpec(raw);
  const W = 360;
  const H = 200;
  const pad = 26;
  const plotW = W - pad * 2;
  const plotH = H - pad * 2;

  const toX = (x: number) => pad + ((x - spec.xMin) / (spec.xMax - spec.xMin)) * plotW;
  const toY = (y: number) => H - pad - ((y - spec.yMin) / (spec.yMax - spec.yMin)) * plotH;

  const xAxisY = spec.yMin <= 0 && spec.yMax >= 0 ? toY(0) : H - pad;
  const yAxisX = spec.xMin <= 0 && spec.xMax >= 0 ? toX(0) : pad;

  const gridStroke = paper ? 'rgba(20,20,20,0.08)' : 'rgba(255,255,255,0.09)';
  const axisStroke = paper ? 'rgba(20,20,20,0.45)' : 'rgba(255,255,255,0.45)';
  const textFill = paper ? '#3f3f46' : '#a1a1aa';

  const paths = spec.fns.map((fn, idx) => {
    const steps = 120;
    const segments: string[] = [];
    let open = false;
    for (let i = 0; i <= steps; i += 1) {
      const x = spec.xMin + (i / steps) * (spec.xMax - spec.xMin);
      const y = evalMathExpr(fn.expr, x);
      if (!Number.isFinite(y) || y < spec.yMin - (spec.yMax - spec.yMin) || y > spec.yMax + (spec.yMax - spec.yMin)) {
        open = false;
        continue;
      }
      const px = toX(x).toFixed(1);
      const py = toY(y).toFixed(1);
      segments.push(`${open ? 'L' : 'M'}${px},${py}`);
      open = true;
    }
    return { d: segments.join(' '), color: GRAPH_COLORS[idx % GRAPH_COLORS.length], label: fn.label };
  });

  return (
    <div
      className="mt-1.5 rounded-xl p-2"
      style={{
        background: paper ? 'rgba(255,255,255,0.65)' : 'rgba(255,255,255,0.04)',
        border: paper ? '1px solid rgba(20,20,20,0.1)' : '1px solid var(--card-border)',
      }}
    >
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto overflow-visible">
        {[0.25, 0.5, 0.75].map((t) => (
          <React.Fragment key={t}>
            <line x1={pad + t * plotW} y1={pad} x2={pad + t * plotW} y2={H - pad} stroke={gridStroke} strokeDasharray="3 3" />
            <line x1={pad} y1={pad + t * plotH} x2={W - pad} y2={pad + t * plotH} stroke={gridStroke} strokeDasharray="3 3" />
          </React.Fragment>
        ))}
        <line x1={pad} y1={xAxisY} x2={W - pad} y2={xAxisY} stroke={axisStroke} strokeWidth="1.2" />
        <line x1={yAxisX} y1={pad} x2={yAxisX} y2={H - pad} stroke={axisStroke} strokeWidth="1.2" />

        <text x={pad} y={H - 6} fontSize="9" fill={textFill}>{spec.xMin}</text>
        <text x={W - pad} y={H - 6} fontSize="9" textAnchor="end" fill={textFill}>{spec.xMax}</text>
        <text x={6} y={pad + 4} fontSize="9" fill={textFill}>{spec.yMax}</text>
        <text x={6} y={H - pad} fontSize="9" fill={textFill}>{spec.yMin}</text>

        {paths.map((p, i) => (
          <path key={i} d={p.d} fill="none" stroke={p.color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        ))}

        {spec.points.map((pt, i) => {
          const cx = toX(pt.x);
          const cy = toY(pt.y);
          return (
            <g key={i}>
              <circle cx={cx} cy={cy} r="3.6" fill="#ff5a1f" stroke={paper ? '#fff' : '#18181b'} strokeWidth="1.5" />
              <text x={cx + 6} y={cy - 5} fontSize="9.5" fontWeight="600" fill={paper ? '#141414' : '#f4f4f5'}>
                {pt.label}
              </text>
            </g>
          );
        })}
      </svg>
      {paths.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-2 px-1">
          {paths.map((p, i) => (
            <span key={i} className="inline-flex items-center gap-1 text-[10px] font-medium" style={{ color: textFill }}>
              <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: p.color }} />
              {p.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

interface ArchEdge {
  from: string;
  to: string;
  label?: string;
}

function parseArchSpec(raw: string): { nodes: string[]; edges: ArchEdge[] } {
  const nodes: string[] = [];
  const edges: ArchEdge[] = [];
  const addNode = (name: string) => {
    const clean = name.replace(/^\[|\]$/g, '').trim();
    if (clean && !nodes.includes(clean)) nodes.push(clean);
    return clean;
  };

  for (const rawLine of raw.split('\n')) {
    const line = rawLine.trim();
    if (!line || /^\[(ARCH|SKETCH)\]$/i.test(line)) continue;
    const parts = line.split(/\s*(?:--([^->]+?)-->|->)\s*/);
    if (parts.length < 3) continue;
    for (let i = 0; i + 2 < parts.length; i += 2) {
      const from = addNode(parts[i]);
      const label = parts[i + 1]?.trim();
      const to = addNode(parts[i + 2]);
      if (from && to) edges.push({ from, to, label });
    }
  }
  return { nodes, edges };
}

function ArchSketchSvg({ raw, paper }: { raw: string; paper: boolean }) {
  const { nodes, edges } = parseArchSpec(raw);
  if (!nodes.length) {
    return <p className="mt-1 whitespace-pre-line text-[12px] opacity-80">{raw}</p>;
  }

  const cols = nodes.length <= 3 ? nodes.length : 2;
  const boxW = cols === 3 ? 104 : 148;
  const boxH = 38;
  const gapX = cols === 3 ? 18 : 34;
  const gapY = 34;
  const pad = 16;
  const rows = Math.ceil(nodes.length / cols);
  const W = pad * 2 + cols * boxW + Math.max(0, cols - 1) * gapX;
  const H = pad * 2 + rows * boxH + Math.max(0, rows - 1) * gapY;

  const posMap = new Map<string, { x: number; y: number }>();
  nodes.forEach((name, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    posMap.set(name, {
      x: pad + col * (boxW + gapX),
      y: pad + row * (boxH + gapY),
    });
  });

  const stroke = paper ? '#1f2937' : '#e4e4e7';
  const boxFill = paper ? '#fffdf8' : 'rgba(255,255,255,0.06)';
  const textFill = paper ? '#141414' : '#f4f4f5';

  return (
    <div
      className="mt-1.5 rounded-xl p-2"
      style={{
        background: paper ? 'rgba(255,255,255,0.65)' : 'rgba(255,255,255,0.04)',
        border: paper ? '1px solid rgba(20,20,20,0.1)' : '1px solid var(--card-border)',
      }}
    >
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto overflow-visible">
        <defs>
          <marker id="inksight-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#ff5a1f" />
          </marker>
        </defs>

        {edges.map((edge, idx) => {
          const a = posMap.get(edge.from);
          const b = posMap.get(edge.to);
          if (!a || !b) return null;
          const x1 = a.x + boxW / 2;
          const y1 = a.y + boxH / 2;
          const x2 = b.x + boxW / 2;
          const y2 = b.y + boxH / 2;
          const dx = x2 - x1;
          const dy = y2 - y1;
          const dist = Math.hypot(dx, dy) || 1;
          const sx = x1 + (dx / dist) * (Math.abs(dx) > Math.abs(dy) ? boxW / 2 : 12);
          const sy = y1 + (dy / dist) * (Math.abs(dy) >= Math.abs(dx) ? boxH / 2 : 10);
          const ex = x2 - (dx / dist) * (Math.abs(dx) > Math.abs(dy) ? boxW / 2 + 4 : 14);
          const ey = y2 - (dy / dist) * (Math.abs(dy) >= Math.abs(dx) ? boxH / 2 + 4 : 12);
          const mx = (sx + ex) / 2;
          const my = (sy + ey) / 2;
          return (
            <g key={idx}>
              <line
                x1={sx}
                y1={sy}
                x2={ex}
                y2={ey}
                stroke="#ff5a1f"
                strokeWidth="1.6"
                strokeLinecap="round"
                markerEnd="url(#inksight-arrow)"
              />
              {edge.label && (
                <text x={mx} y={my - 4} fontSize="8.5" fontWeight="600" textAnchor="middle" fill="#ff5a1f">
                  {edge.label}
                </text>
              )}
            </g>
          );
        })}

        {nodes.map((name) => {
          const p = posMap.get(name)!;
          const short = name.length > 18 ? `${name.slice(0, 17)}…` : name;
          return (
            <g key={name}>
              {/* Hand-drawn subtle double-sketch rectangle */}
              <rect x={p.x + 1} y={p.y + 1} width={boxW} height={boxH} rx="8" fill="none" stroke={stroke} strokeOpacity="0.22" strokeWidth="1" />
              <rect x={p.x} y={p.y} width={boxW} height={boxH} rx="8" fill={boxFill} stroke={stroke} strokeWidth="1.3" />
              <text x={p.x + boxW / 2} y={p.y + boxH / 2 + 3.5} fontSize="10.5" fontWeight="600" textAnchor="middle" fill={textFill}>
                {short}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function InkDiagram({ raw, paper }: { raw: string; paper: boolean }) {
  const trimmed = raw.trim();
  if (/^\[GRAPH\]/i.test(trimmed)) return <MathGraphSvg raw={trimmed} paper={paper} />;
  if (/^\[(ARCH|SKETCH)\]/i.test(trimmed) || /->/.test(trimmed)) {
    return <ArchSketchSvg raw={trimmed} paper={paper} />;
  }
  return <p className="mt-1 whitespace-pre-line text-[12px] leading-relaxed">{trimmed}</p>;
}

export function InkCodeBlock({ code, paper }: { code: string; paper: boolean }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard?.writeText(code).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }).catch(() => {});
  };

  return (
    <div
      className="mt-1.5 overflow-hidden rounded-xl border"
      style={{
        background: paper ? '#1c1917' : 'rgba(0,0,0,0.35)',
        borderColor: paper ? 'rgba(20,20,20,0.16)' : 'var(--card-border)',
        color: '#f5f5f4',
      }}
    >
      <div className="flex items-center justify-between border-b border-white/10 px-2.5 py-1 text-[10px] text-stone-400">
        <span>Snippet</span>
        <button type="button" onClick={handleCopy} className="font-semibold text-orange-400 hover:text-orange-300">
          {copied ? 'Copied ✓' : 'Copy'}
        </button>
      </div>
      <pre className="overflow-x-auto p-2.5 text-[11.5px] leading-relaxed font-mono">
        <code>{code}</code>
      </pre>
    </div>
  );
}
