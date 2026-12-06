import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Circle,
  Crop,
  Download,
  Eraser,
  GripVertical,
  Highlighter,
  Layers,
  Loader2,
  Minus,
  MousePointer,
  Move,
  PenTool,
  Redo2,
  Search,
  Shapes,
  Sparkles,
  Square,
  Trash2,
  Type,
  Undo2,
  Wand2,
  X,
} from 'lucide-react';
import { useAppStore } from '../../state/store';
import { useCanvasStore } from './canvasStore';
import { BoardBackdrop, CanvasTool, PRESET_COLORS, ShapeType, STROKE_SIZES } from './drawingTypes';
import { findInstantTypedVector, generateCustomShapePath, searchShapePresets, SHAPE_CATALOG } from './shapeLibrary';

interface CanvasToolbarProps {
  className?: string;
  onClose?: () => void;
  openDownward?: boolean;
  onGripPointerDown?: (e: React.PointerEvent<HTMLDivElement>) => void;
  onInteractiveHover?: (inside: boolean) => void;
  onPopoverOpenChange?: (open: boolean) => void;
  aiBusy?: boolean;
}

const BACKDROP_META: Record<BoardBackdrop, { label: string; badge: string }> = {
  transparent: { label: 'Live Screen Overlay (click to cycle)', badge: 'Screen' },
  dim: { label: 'Dimmed Focus Overlay', badge: 'Dim' },
  blackboard: { label: 'Slate Blackboard', badge: 'Dark' },
  whiteboard: { label: 'Paper Whiteboard', badge: 'Light' },
};

function ShapeMiniPreview({ type, customPath }: { type: ShapeType; customPath?: string }) {
  const path = customPath || SHAPE_CATALOG.find((s) => s.type === type)?.svgPath;
  if (path) {
    return (
      <svg viewBox="0 0 100 100" className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round">
        <path d={path} />
      </svg>
    );
  }
  switch (type) {
    case 'rectangle': return <Square className="w-3.5 h-3.5 shrink-0" />;
    case 'circle': return <Circle className="w-3.5 h-3.5 shrink-0" />;
    case 'line': return <Minus className="w-3.5 h-3.5 shrink-0" />;
    case 'dashed_line':
      return (
        <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.4" strokeDasharray="4 3">
          <line x1="3" y1="12" x2="21" y2="12" />
        </svg>
      );
    case 'arrow': return <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />;
    case 'double_arrow': return <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />;
    case 'curved_arrow':
      return (
        <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round">
          <path d="M4 17 Q12 4 19 10" />
          <path d="M16 5 L20 10 L14 12" />
        </svg>
      );
    case 'triangle':
      return (
        <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2">
          <polygon points="12,4 21,20 3,20" />
        </svg>
      );
    case 'diamond':
      return (
        <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2">
          <polygon points="12,3 21,12 12,21 3,12" />
        </svg>
      );
    case 'star':
      return (
        <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2">
          <polygon points="12,2 15,9 22,9 16.5,14 18.5,21 12,17 5.5,21 7.5,14 2,9 9,9" />
        </svg>
      );
    case 'cloud':
      return (
        <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M6.5 19h11a4.5 4.5 0 0 0 .9-8.9A6 6 0 0 0 6.8 8.3 4.5 4.5 0 0 0 6.5 19Z" />
        </svg>
      );
    case 'speech_bubble':
      return (
        <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M4 5h16v11H9l-5 4V5z" />
        </svg>
      );
    default: return <Shapes className="w-3.5 h-3.5 shrink-0" />;
  }
}

export const CanvasToolbar: React.FC<CanvasToolbarProps> = ({
  className = '',
  onClose,
  openDownward = true,
  onGripPointerDown,
  onInteractiveHover,
  onPopoverOpenChange,
  aiBusy = false,
}) => {
  const {
    tool,
    setTool,
    shape,
    setShape,
    customShapePath,
    customShapeLabel,
    recentCustomShapes,
    setCustomShape,
    color,
    setColor,
    size,
    setSize,
    backdrop,
    cycleBackdrop,
    smoothInk,
    toggleSmoothInk,
    shapeFill,
    toggleShapeFill,
    noteBackdrop,
    toggleNoteBackdrop,
    history,
    redoStack,
    strokes,
    shapes,
    texts,
    undo,
    redo,
    clear,
    setOpen,
    onSaveTrigger,
    onSnipTrigger,
    onAskAiTrigger,
  } = useCanvasStore();

  const [showShapePicker, setShowShapePicker] = useState(false);
  const [showStylePicker, setShowStylePicker] = useState(false);
  const [shapeQuery, setShapeQuery] = useState('');
  const [shapeGenBusy, setShapeGenBusy] = useState(false);
  const [shapeGenError, setShapeGenError] = useState('');

  const toolbarRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const canUndo = history.length > 0;
  const canRedo = redoStack.length > 0;
  const hasContent = strokes.length > 0 || shapes.length > 0 || texts.length > 0;

  const filteredPresets = useMemo(() => searchShapePresets(shapeQuery), [shapeQuery]);
  const instantExtra = useMemo(() => {
    if (!shapeQuery.trim()) return null;
    if (filteredPresets.some((p) => p.label.toLowerCase() === shapeQuery.trim().toLowerCase())) return null;
    return findInstantTypedVector(shapeQuery);
  }, [shapeQuery, filteredPresets]);

  useEffect(() => {
    onPopoverOpenChange?.(showShapePicker || showStylePicker);
    if (showShapePicker) {
      setTimeout(() => searchInputRef.current?.focus(), 30);
    }
  }, [showShapePicker, showStylePicker, onPopoverOpenChange]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (toolbarRef.current && !toolbarRef.current.contains(e.target as Node)) {
        setShowShapePicker(false);
        setShowStylePicker(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const closeAllPickers = () => {
    setShowShapePicker(false);
    setShowStylePicker(false);
    setShapeGenError('');
  };

  const handleClose = () => {
    closeAllPickers();
    if (onClose) onClose();
    else setOpen(false);
  };

  const chooseTool = (next: CanvasTool) => {
    closeAllPickers();
    setTool(tool === next ? 'pointer' : next);
  };

  const handleGenerateTypedShape = async () => {
    const query = shapeQuery.trim();
    if (!query || shapeGenBusy) return;
    setShapeGenError('');

    if (instantExtra) {
      setCustomShape(instantExtra.label, instantExtra.path);
      setShowShapePicker(false);
      return;
    }

    if (filteredPresets.length === 1) {
      setShape(filteredPresets[0].type);
      setTool('shape');
      setShowShapePicker(false);
      return;
    }

    setShapeGenBusy(true);
    try {
      const res = await generateCustomShapePath(query, useAppStore.getState().state);
      if (res.ok && res.path) {
        setCustomShape(res.label, res.path);
        setShowShapePicker(false);
      } else {
        setShapeGenError(res.error || 'Could not create that shape.');
      }
    } finally {
      setShapeGenBusy(false);
    }
  };

  const stopAll = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  const popoverPlacement = openDownward ? 'top-full mt-2' : 'bottom-full mb-2';

  const toolBtnClass = (active: boolean, activeStyle = 'bg-accent text-white shadow-sm ring-1 ring-white/20') =>
    `h-7 w-7 rounded-lg transition-all flex items-center justify-center cursor-pointer ${
      active ? activeStyle : 'text-zinc-400 hover:text-white hover:bg-white/10'
    }`;

  return (
    <div
      ref={toolbarRef}
      data-canvas-interactive="true"
      className={`select-none flex items-center flex-nowrap shrink-0 w-fit max-w-[calc(100vw-24px)] shadow-[0_12px_40px_rgba(0,0,0,0.55)] rounded-2xl border border-white/15 bg-[#10131a]/92 backdrop-blur-2xl px-2 py-1.5 gap-1 electron-no-drag ${className}`}
      style={{ pointerEvents: 'auto' }}
      onPointerDown={stopAll}
      onMouseDown={stopAll}
      onClick={stopAll}
      onMouseEnter={() => {
        onInteractiveHover?.(true);
        window.electronAPI?.setIgnoreMouseEvents?.(false);
      }}
      onMouseLeave={() => {
        onInteractiveHover?.(false);
        if (!showShapePicker && !showStylePicker && tool === 'pointer') {
          window.electronAPI?.setIgnoreMouseEvents?.(true, { forward: true });
        }
      }}
    >
      {/* Drag Grip */}
      {onGripPointerDown && (
        <div
          onPointerDown={onGripPointerDown}
          title="Drag studio bar anywhere"
          className="px-0.5 py-1 text-zinc-500 hover:text-zinc-200 cursor-grab active:cursor-grabbing flex items-center"
        >
          <GripVertical className="w-3.5 h-3.5" />
        </div>
      )}

      {/* Group 1: Navigation & Writing */}
      <div className="flex items-center gap-0.5 bg-white/[0.04] rounded-xl p-0.5 border border-white/[0.06]">
        <button
          type="button"
          onClick={() => {
            closeAllPickers();
            setTool('pointer');
          }}
          className={toolBtnClass(tool === 'pointer')}
          title="Pointer Pass-Through (V / Esc) — Click underlying windows"
        >
          <MousePointer className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => chooseTool('select')}
          className={toolBtnClass(tool === 'select')}
          title="Move & Edit Items (M)"
        >
          <Move className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => chooseTool('pen')}
          className={toolBtnClass(tool === 'pen')}
          title="Smooth Calligraphy Pen (P)"
        >
          <PenTool className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => chooseTool('highlighter')}
          className={toolBtnClass(tool === 'highlighter', 'bg-amber-400 text-zinc-950 shadow-sm')}
          title="Highlighter (H)"
        >
          <Highlighter className="w-3.5 h-3.5" />
        </button>

        {/* Shapes & Type-Any-Shape Picker */}
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setShowStylePicker(false);
              if (tool !== 'shape') {
                setTool('shape');
                setShowShapePicker(true);
              } else {
                setShowShapePicker((v) => !v);
              }
            }}
            className={`h-7 px-1.5 rounded-lg transition-all flex items-center gap-1 cursor-pointer ${
              tool === 'shape'
                ? 'bg-accent text-white shadow-sm ring-1 ring-white/20'
                : 'text-zinc-400 hover:text-white hover:bg-white/10'
            }`}
            title={
              shape === 'custom' && customShapeLabel
                ? `Shape: ${customShapeLabel} (click to search/type any shape)`
                : 'Shapes (S — Type any shape name!)'
            }
          >
            <ShapeMiniPreview type={shape} customPath={shape === 'custom' ? customShapePath : undefined} />
            {openDownward ? <ChevronDown className="w-2.5 h-2.5 opacity-75" /> : <ChevronUp className="w-2.5 h-2.5 opacity-75" />}
          </button>

          {showShapePicker && (
            <div className={`absolute left-0 ${popoverPlacement} p-2.5 bg-[#11151f]/98 backdrop-blur-2xl border border-white/15 rounded-2xl shadow-[0_18px_50px_rgba(0,0,0,0.65)] z-[10050] w-[300px]`}>
              {/* Type-Any-Shape Search + AI Generate Input */}
              <div className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-black/40 px-2.5 py-1.5 focus-within:border-accent/70">
                <Search className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={shapeQuery}
                  onChange={(e) => {
                    setShapeQuery(e.target.value);
                    setShapeGenError('');
                  }}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleGenerateTypedShape();
                    } else if (e.key === 'Escape') {
                      setShowShapePicker(false);
                    }
                  }}
                  placeholder="Type any shape (rocket, db, hex)..."
                  className="w-full bg-transparent text-xs text-white placeholder:text-zinc-500 focus:outline-none"
                />
                {shapeQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setShapeQuery('');
                      setShapeGenError('');
                    }}
                    className="text-zinc-500 hover:text-zinc-200 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              {/* Quick Instant Match or AI Create Action */}
              {shapeQuery.trim() && (
                <div className="mt-2">
                  <button
                    type="button"
                    disabled={shapeGenBusy}
                    onClick={() => { void handleGenerateTypedShape(); }}
                    className="w-full flex items-center justify-between gap-2 rounded-xl bg-accent/18 hover:bg-accent/28 border border-accent/35 px-2.5 py-1.5 text-[11px] font-semibold text-white transition-colors cursor-pointer disabled:opacity-60"
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      {shapeGenBusy ? (
                        <Loader2 className="w-3.5 h-3.5 text-accent animate-spin shrink-0" />
                      ) : instantExtra ? (
                        <ShapeMiniPreview type="custom" customPath={instantExtra.path} />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5 text-accent shrink-0" />
                      )}
                      <span className="truncate">
                        {shapeGenBusy
                          ? `Sketching "${shapeQuery.trim()}"…`
                          : instantExtra
                            ? `Use "${instantExtra.label}" vector shape`
                            : `Create "${shapeQuery.trim()}" shape`}
                      </span>
                    </span>
                    <span className="text-[9px] uppercase tracking-wider text-accent shrink-0">Enter</span>
                  </button>
                  {shapeGenError && (
                    <p className="mt-1 px-1 text-[10px] text-rose-400">{shapeGenError}</p>
                  )}
                </div>
              )}

              {/* Recent AI/Typed Custom Shapes */}
              {recentCustomShapes.length > 0 && !shapeQuery.trim() && (
                <div className="mt-2">
                  <span className="text-[9px] font-semibold uppercase tracking-wider text-zinc-500 px-1 block mb-1">
                    Custom Shapes
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {recentCustomShapes.map((c) => (
                      <button
                        type="button"
                        key={c.label}
                        onClick={() => {
                          setCustomShape(c.label, c.path);
                          setShowShapePicker(false);
                        }}
                        className={`flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11px] border transition-colors cursor-pointer ${
                          shape === 'custom' && customShapeLabel === c.label
                            ? 'bg-accent/20 text-white border-accent/50'
                            : 'bg-white/[0.04] text-zinc-300 border-white/10 hover:bg-white/10'
                        }`}
                      >
                        <ShapeMiniPreview type="custom" customPath={c.path} />
                        <span className="truncate max-w-[85px]">{c.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Scrollable 32+ Preset Shape Grid */}
              <div className="mt-2 max-h-[210px] overflow-y-auto pr-0.5 grid grid-cols-2 gap-1" onWheel={(e) => e.stopPropagation()}>
                {filteredPresets.map((sh) => (
                  <button
                    type="button"
                    key={sh.type}
                    onClick={() => {
                      setShape(sh.type);
                      setTool('shape');
                      setShowShapePicker(false);
                    }}
                    className={`flex items-center gap-2 px-2 py-1.5 text-xs rounded-lg transition-colors cursor-pointer text-left ${
                      shape === sh.type && tool === 'shape'
                        ? 'bg-accent/25 text-white font-medium border border-accent/40'
                        : 'text-zinc-300 hover:text-white hover:bg-white/10 border border-transparent'
                    }`}
                  >
                    <ShapeMiniPreview type={sh.type} />
                    <span className="text-[11px] truncate">{sh.label}</span>
                  </button>
                ))}
                {filteredPresets.length === 0 && !instantExtra && (
                  <p className="col-span-2 py-3 text-center text-[11px] text-zinc-500">
                    Press Enter above to synthesize "{shapeQuery.trim()}"
                  </p>
                )}
              </div>

              <div className="mt-2 pt-2 border-t border-white/10 flex items-center justify-between px-1">
                <span className="text-[10px] text-zinc-400">Hold Shift while dragging to snap 1:1</span>
                <button
                  type="button"
                  onClick={toggleShapeFill}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-semibold transition-colors cursor-pointer ${
                    shapeFill ? 'bg-accent text-white' : 'bg-white/10 text-zinc-300 hover:text-white'
                  }`}
                >
                  {shapeFill ? 'Fill On' : 'Outline'}
                </button>
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => chooseTool('text')}
          className={toolBtnClass(tool === 'text')}
          title="Multi-line Screen Note (T — Double-click any note to edit)"
        >
          <Type className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => chooseTool('laser')}
          className={toolBtnClass(tool === 'laser', 'bg-orange-500 text-white shadow-sm')}
          title="Laser Pointer (L — auto fades)"
        >
          <Wand2 className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => chooseTool('eraser')}
          className={toolBtnClass(tool === 'eraser', 'bg-rose-500 text-white shadow-sm')}
          title="Precision & Loop Eraser (E)"
        >
          <Eraser className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Group 2: Color / Size / Surface */}
      <div className="relative flex items-center gap-1">
        <button
          type="button"
          onClick={() => {
            setShowStylePicker((v) => !v);
            setShowShapePicker(false);
          }}
          className="h-7 px-2 rounded-xl border border-white/12 bg-white/[0.04] hover:bg-white/10 transition-all flex items-center gap-1.5 cursor-pointer"
          title="Ink Color, Brush Size & Writing Style"
        >
          <span
            className="w-3 h-3 rounded-full border border-white/30 shrink-0"
            style={{ backgroundColor: color }}
          />
          <span className="text-[10px] font-semibold text-zinc-200 tabular-nums">{size}px</span>
        </button>

        {showStylePicker && (
          <div className={`absolute left-1/2 -translate-x-1/2 ${popoverPlacement} p-2.5 bg-[#11151f]/98 backdrop-blur-2xl border border-white/15 rounded-2xl shadow-2xl z-[10050] w-[216px] space-y-2.5`}>
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">Ink Color</span>
                <label className="text-[10px] text-accent cursor-pointer hover:underline flex items-center gap-1">
                  Custom
                  <input
                    type="color"
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    className="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer"
                  />
                </label>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {PRESET_COLORS.map((c) => (
                  <button
                    type="button"
                    key={c.value}
                    onClick={() => setColor(c.value)}
                    className={`w-6 h-6 rounded-full border transition-all cursor-pointer mx-auto ${
                      color === c.value
                        ? 'border-accent ring-2 ring-accent/50 scale-110'
                        : 'border-white/20 hover:scale-105'
                    }`}
                    style={{ backgroundColor: c.value }}
                    title={c.name}
                  />
                ))}
              </div>
            </div>

            <div className="border-t border-white/10 pt-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 block mb-1">Stroke Size</span>
              <div className="grid grid-cols-4 gap-1">
                {STROKE_SIZES.map((s) => (
                  <button
                    type="button"
                    key={s.value}
                    onClick={() => setSize(s.value)}
                    className={`py-1 text-[10px] rounded-lg transition-colors cursor-pointer ${
                      size === s.value
                        ? 'bg-accent text-white font-semibold'
                        : 'bg-white/[0.06] text-zinc-300 hover:text-white'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="border-t border-white/10 pt-2 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] text-zinc-300">Calligraphic Pen</span>
                <button
                  type="button"
                  onClick={toggleSmoothInk}
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                    smoothInk ? 'bg-accent/25 text-accent' : 'bg-white/10 text-zinc-400'
                  }`}
                >
                  {smoothInk ? 'Smooth' : 'Uniform'}
                </button>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[10px] text-zinc-300">Note Card Pill</span>
                <button
                  type="button"
                  onClick={toggleNoteBackdrop}
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                    noteBackdrop === 'pill' ? 'bg-accent/25 text-accent' : 'bg-white/10 text-zinc-400'
                  }`}
                >
                  {noteBackdrop === 'pill' ? 'Pill On' : 'Plain'}
                </button>
              </div>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={() => {
            closeAllPickers();
            cycleBackdrop();
          }}
          className={`h-7 px-2 rounded-xl border text-[10px] font-semibold flex items-center gap-1 transition-all cursor-pointer ${
            backdrop !== 'transparent'
              ? 'border-accent/50 bg-accent/20 text-white'
              : 'border-white/12 bg-white/[0.04] text-zinc-300 hover:text-white hover:bg-white/10'
          }`}
          title={BACKDROP_META[backdrop].label}
        >
          <Layers className="w-3 h-3" />
          <span>{BACKDROP_META[backdrop].badge}</span>
        </button>
      </div>

      {/* Group 3: History */}
      <div className="flex items-center gap-0.5">
        <button
          type="button"
          onClick={() => undo()}
          disabled={!canUndo}
          className="h-7 w-7 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10 disabled:opacity-25 disabled:pointer-events-none transition-all cursor-pointer"
          title="Undo (Ctrl+Z)"
        >
          <Undo2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => redo()}
          disabled={!canRedo}
          className="h-7 w-7 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/10 disabled:opacity-25 disabled:pointer-events-none transition-all cursor-pointer"
          title="Redo (Ctrl+Y)"
        >
          <Redo2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => clear()}
          disabled={!hasContent}
          className="h-7 w-7 rounded-lg flex items-center justify-center text-zinc-400 hover:text-rose-400 hover:bg-rose-500/15 disabled:opacity-25 disabled:pointer-events-none transition-all cursor-pointer"
          title="Clear All (C)"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="w-px h-4 bg-white/12 mx-0.5" />

      {/* Group 4: Snip, Ask AI, Export, Close */}
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => {
            closeAllPickers();
            if (tool === 'snip') {
              setTool('pointer');
              return;
            }
            setTool('snip');
            onSnipTrigger?.();
          }}
          className={toolBtnClass(tool === 'snip')}
          title="Snip Area (X)"
        >
          <Crop className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          disabled={aiBusy}
          onClick={() => {
            closeAllPickers();
            onAskAiTrigger?.();
          }}
          className="h-7 px-2.5 rounded-xl bg-accent hover:opacity-95 text-white text-[11px] font-semibold flex items-center gap-1.5 shadow-sm transition-all disabled:opacity-50 cursor-pointer shrink-0"
          title="Ask FloatGPT AI about selection or sketch (Enter)"
        >
          <Sparkles className={`w-3.5 h-3.5 ${aiBusy ? 'animate-spin' : ''}`} />
          <span>{aiBusy ? 'Reading…' : 'Ask AI'}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            closeAllPickers();
            onSaveTrigger?.();
          }}
          className="h-7 w-7 rounded-lg flex items-center justify-center text-zinc-400 hover:text-emerald-400 hover:bg-emerald-500/15 transition-all cursor-pointer"
          title="Export Composite PNG"
        >
          <Download className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={handleClose}
          className="h-7 w-7 rounded-lg flex items-center justify-center text-zinc-400 hover:text-rose-400 hover:bg-rose-500/20 transition-colors cursor-pointer"
          title="Exit Screen Canvas (Esc)"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
