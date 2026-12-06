import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { FEATURE_FLAGS } from '../../config/featureFlags';
import { simplifyPoints } from './canvasInk';
import {
  MAX_DRAWING_ITEMS,
  MAX_HISTORY_ITEMS,
  sanitizeBackdrop,
  sanitizeCanvasDocument,
  sanitizeColor,
  sanitizeNoteText,
  sanitizeShapeType,
  sanitizeTool,
} from './canvasSecurity';
import {
  BoardBackdrop,
  CanvasHistoryItem,
  CanvasTool,
  CustomShapePreset,
  DrawingStroke,
  ShapeElement,
  ShapeType,
  TextElement,
} from './drawingTypes';

interface CanvasState {
  isOpen: boolean;
  tool: CanvasTool;
  shape: ShapeType;
  customShapePath: string;
  customShapeLabel: string;
  recentCustomShapes: CustomShapePreset[];
  color: string;
  size: number;
  backdrop: BoardBackdrop;
  smoothInk: boolean;
  shapeFill: boolean;
  noteBackdrop: 'pill' | 'none';
  strokes: DrawingStroke[];
  shapes: ShapeElement[];
  texts: TextElement[];
  history: CanvasHistoryItem[];
  redoStack: CanvasHistoryItem[];

  // Actions
  setOpen: (open: boolean) => void;
  toggleOpen: () => void;
  setTool: (tool: CanvasTool) => void;
  setShape: (shape: ShapeType) => void;
  setCustomShape: (label: string, path: string) => void;
  setColor: (color: string) => void;
  setSize: (size: number) => void;
  setBackdrop: (backdrop: BoardBackdrop) => void;
  cycleBackdrop: () => void;
  toggleSmoothInk: () => void;
  toggleShapeFill: () => void;
  toggleNoteBackdrop: () => void;
  setStrokes: (strokes: DrawingStroke[] | ((prev: DrawingStroke[]) => DrawingStroke[])) => void;
  setShapes: (shapes: ShapeElement[] | ((prev: ShapeElement[]) => ShapeElement[])) => void;
  setTexts: (texts: TextElement[] | ((prev: TextElement[]) => TextElement[])) => void;
  commitStroke: (stroke: DrawingStroke) => void;
  commitShape: (shape: ShapeElement) => void;
  commitText: (text: TextElement) => void;
  updateText: (id: string, next: Partial<Pick<TextElement, 'text' | 'color' | 'fontSize' | 'backdrop' | 'x' | 'y'>>) => void;
  moveItem: (kind: 'stroke' | 'shape' | 'text', id: string, dx: number, dy: number) => void;
  replaceDrawing: (next: { strokes?: DrawingStroke[]; shapes?: ShapeElement[]; texts?: TextElement[] }) => void;
  pushHistory: () => void;
  undo: () => void;
  redo: () => void;
  clear: () => void;

  // Callbacks for save, snip, AI, and chat triggers
  onSaveTrigger?: () => void;
  onSnipTrigger?: () => void;
  onAskAiTrigger?: () => void;
  onOpenChatTrigger?: () => void;
  registerSaveTrigger: (fn: () => void) => void;
  registerSnipTrigger: (fn: () => void) => void;
  registerAskAiTrigger: (fn: () => void) => void;
  registerOpenChatTrigger: (fn: () => void) => void;
}

const DRAWING_KEY = 'floatgpt-canvas-drawing';
const BACKDROP_ORDER: BoardBackdrop[] = ['transparent', 'dim', 'blackboard', 'whiteboard'];

let drawingTimer: ReturnType<typeof setTimeout> | undefined;

function readDrawing(): { strokes: DrawingStroke[]; shapes: ShapeElement[]; texts: TextElement[] } | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(DRAWING_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return sanitizeCanvasDocument(parsed);
  } catch {
    return null;
  }
}

function writeDrawing(state: { strokes: DrawingStroke[]; shapes: ShapeElement[]; texts: TextElement[] }) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(
      DRAWING_KEY,
      JSON.stringify({
        strokes: state.strokes.slice(-MAX_DRAWING_ITEMS),
        shapes: state.shapes.slice(-MAX_DRAWING_ITEMS),
        texts: state.texts.slice(-MAX_DRAWING_ITEMS),
      }),
    );
  } catch {
    /* a full disk should not freeze the pen */
  }
}

function scheduleDrawingSave() {
  if (typeof window === 'undefined') return;
  clearTimeout(drawingTimer);
  drawingTimer = setTimeout(() => {
    drawingTimer = undefined;
    const { strokes, shapes, texts } = useCanvasStore.getState();
    writeDrawing({ strokes, shapes, texts });
  }, 800);
}

const savedDrawing = readDrawing();

function remember(state: CanvasState): CanvasHistoryItem {
  return {
    strokes: state.strokes,
    shapes: state.shapes,
    texts: state.texts,
  };
}

function withHistory(
  state: CanvasState,
  next: { strokes?: DrawingStroke[]; shapes?: ShapeElement[]; texts?: TextElement[] },
) {
  return {
    history: [...state.history.slice(-(MAX_HISTORY_ITEMS - 1)), remember(state)],
    redoStack: [] as CanvasHistoryItem[],
    strokes: next.strokes ?? state.strokes,
    shapes: next.shapes ?? state.shapes,
    texts: next.texts ?? state.texts,
  };
}

let canvasSaveTimer: ReturnType<typeof setTimeout> | undefined;
const canvasStorage = createJSONStorage(() => ({
  getItem: (name: string) => localStorage.getItem(name),
  setItem: (name: string, value: string) => {
    clearTimeout(canvasSaveTimer);
    canvasSaveTimer = setTimeout(() => {
      try {
        localStorage.setItem(name, value);
      } catch {
        /* a full disk should not freeze the pen */
      }
    }, 400);
  },
  removeItem: (name: string) => localStorage.removeItem(name),
}));

export const useCanvasStore = create<CanvasState>()(
  persist(
    (set, get) => ({
      isOpen: false,
      tool: 'pen',
      shape: 'rectangle',
      customShapePath: '',
      customShapeLabel: '',
      recentCustomShapes: [],
      color: '#06b6d4',
      size: 5,
      backdrop: 'transparent',
      smoothInk: true,
      shapeFill: false,
      noteBackdrop: 'pill',
      strokes: savedDrawing?.strokes ?? [],
      shapes: savedDrawing?.shapes ?? [],
      texts: savedDrawing?.texts ?? [],
      history: [],
      redoStack: [],

      setOpen: (open) => set({ isOpen: FEATURE_FLAGS.screenCanvas ? open : false }),
      toggleOpen: () => set((s) => ({ isOpen: FEATURE_FLAGS.screenCanvas ? !s.isOpen : false })),
      setTool: (tool) => set({ tool: sanitizeTool(tool) }),
      setShape: (shape) => set({ shape: sanitizeShapeType(shape) }),
      setCustomShape: (label, path) =>
        set((s) => {
          const cleanLabel = label.trim().slice(0, 32) || 'Custom';
          const deduped = [
            { label: cleanLabel, path },
            ...s.recentCustomShapes.filter((item) => item.label.toLowerCase() !== cleanLabel.toLowerCase()),
          ].slice(0, 8);
          return {
            shape: 'custom',
            tool: 'shape',
            customShapeLabel: cleanLabel,
            customShapePath: path,
            recentCustomShapes: deduped,
          };
        }),
      setColor: (color) => set({ color: sanitizeColor(color) }),
      setSize: (size) => set({ size: Number.isFinite(size) ? Math.max(1, Math.min(64, size)) : 5 }),
      setBackdrop: (backdrop) => set({ backdrop: sanitizeBackdrop(backdrop) }),
      cycleBackdrop: () =>
        set((s) => {
          const idx = BACKDROP_ORDER.indexOf(s.backdrop);
          return { backdrop: BACKDROP_ORDER[(idx + 1) % BACKDROP_ORDER.length] };
        }),
      toggleSmoothInk: () => set((s) => ({ smoothInk: !s.smoothInk })),
      toggleShapeFill: () => set((s) => ({ shapeFill: !s.shapeFill })),
      toggleNoteBackdrop: () => set((s) => ({ noteBackdrop: s.noteBackdrop === 'pill' ? 'none' : 'pill' })),

      setStrokes: (action) =>
        set((s) => ({
          strokes: typeof action === 'function' ? action(s.strokes) : action,
        })),

      setShapes: (action) =>
        set((s) => ({
          shapes: typeof action === 'function' ? action(s.shapes) : action,
        })),

      setTexts: (action) =>
        set((s) => ({
          texts: typeof action === 'function' ? action(s.texts) : action,
        })),

      commitStroke: (stroke) =>
        set((s) =>
          withHistory(s, {
            strokes: [...s.strokes, stroke].slice(-MAX_DRAWING_ITEMS),
          }),
        ),

      commitShape: (shape) =>
        set((s) =>
          withHistory(s, {
            shapes: [...s.shapes, shape].slice(-MAX_DRAWING_ITEMS),
          }),
        ),

      commitText: (text) =>
        set((s) => {
          const clean = sanitizeNoteText(text.text);
          if (!clean.trim()) return {};
          return withHistory(s, {
            texts: [...s.texts, { ...text, text: clean }].slice(-MAX_DRAWING_ITEMS),
          });
        }),

      updateText: (id, next) =>
        set((s) => {
          const idx = s.texts.findIndex((t) => t.id === id);
          if (idx < 0) return {};
          const updated = s.texts.slice();
          const current = updated[idx];
          const cleanText = next.text !== undefined ? sanitizeNoteText(next.text) : current.text;
          if (!cleanText.trim()) {
            updated.splice(idx, 1);
          } else {
            updated[idx] = {
              ...current,
              ...next,
              text: cleanText,
              color: next.color ? sanitizeColor(next.color) : current.color,
            };
          }
          return withHistory(s, { texts: updated });
        }),

      moveItem: (kind, id, dx, dy) =>
        set((s) => {
          if (!Number.isFinite(dx) || !Number.isFinite(dy) || (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5)) {
            return {};
          }
          if (kind === 'text') {
            return withHistory(s, {
              texts: s.texts.map((t) => (t.id === id ? { ...t, x: t.x + dx, y: t.y + dy } : t)),
            });
          }
          if (kind === 'shape') {
            return withHistory(s, {
              shapes: s.shapes.map((sh) =>
                sh.id === id
                  ? {
                      ...sh,
                      startPoint: { x: sh.startPoint.x + dx, y: sh.startPoint.y + dy },
                      endPoint: { x: sh.endPoint.x + dx, y: sh.endPoint.y + dy },
                    }
                  : sh,
              ),
            });
          }
          return withHistory(s, {
            strokes: s.strokes.map((st) =>
              st.id === id
                ? {
                    ...st,
                    points: st.points.map((pt) => ({ ...pt, x: pt.x + dx, y: pt.y + dy })),
                  }
                : st,
            ),
          });
        }),

      replaceDrawing: (next) =>
        set((s) =>
          withHistory(s, {
            strokes: next.strokes?.slice(-MAX_DRAWING_ITEMS),
            shapes: next.shapes?.slice(-MAX_DRAWING_ITEMS),
            texts: next.texts?.slice(-MAX_DRAWING_ITEMS),
          }),
        ),

      pushHistory: () => {
        const state = get();
        set({
          history: [...state.history.slice(-(MAX_HISTORY_ITEMS - 1)), remember(state)],
          redoStack: [],
        });
      },

      undo: () => {
        const { history, strokes, shapes, texts, redoStack } = get();
        if (history.length === 0) return;
        const last = history[history.length - 1];
        set({
          redoStack: [...redoStack.slice(-(MAX_HISTORY_ITEMS - 1)), { strokes, shapes, texts }],
          strokes: last.strokes,
          shapes: last.shapes,
          texts: last.texts,
          history: history.slice(0, -1),
        });
      },

      redo: () => {
        const { redoStack, strokes, shapes, texts, history } = get();
        if (redoStack.length === 0) return;
        const next = redoStack[redoStack.length - 1];
        set({
          history: [...history.slice(-(MAX_HISTORY_ITEMS - 1)), { strokes, shapes, texts }],
          strokes: next.strokes,
          shapes: next.shapes,
          texts: next.texts,
          redoStack: redoStack.slice(0, -1),
        });
      },

      clear: () => {
        const state = get();
        if (state.strokes.length === 0 && state.shapes.length === 0 && state.texts.length === 0) return;
        set(withHistory(state, { strokes: [], shapes: [], texts: [] }));
      },

      registerSaveTrigger: (fn) => set({ onSaveTrigger: fn }),
      registerSnipTrigger: (fn) => set({ onSnipTrigger: fn }),
      registerAskAiTrigger: (fn) => set({ onAskAiTrigger: fn }),
      registerOpenChatTrigger: (fn) => set({ onOpenChatTrigger: fn }),
    }),
    {
      name: 'floatgpt-canvas-storage',
      storage: canvasStorage,
      partialize: (state) => ({
        tool: state.tool,
        shape: state.shape,
        customShapePath: state.customShapePath,
        customShapeLabel: state.customShapeLabel,
        recentCustomShapes: state.recentCustomShapes,
        color: state.color,
        size: state.size,
        backdrop: state.backdrop,
        smoothInk: state.smoothInk,
        shapeFill: state.shapeFill,
        noteBackdrop: state.noteBackdrop,
      }),
      onRehydrateStorage: () => (state) => {
        if (!state) return;
        const cleanDoc = sanitizeCanvasDocument({
          strokes: state.strokes,
          shapes: state.shapes,
          texts: state.texts,
        });
        const strokes = cleanDoc.strokes.map((stroke) => {
          if (!stroke.points || stroke.points.length < 3) return stroke;
          const points = simplifyPoints(stroke.points, 1.5);
          return points.length === stroke.points.length ? stroke : { ...stroke, points };
        });
        useCanvasStore.setState({
          tool: sanitizeTool(state.tool),
          shape: sanitizeShapeType(state.shape),
          color: sanitizeColor(state.color),
          backdrop: sanitizeBackdrop(state.backdrop),
          strokes,
          shapes: cleanDoc.shapes,
          texts: cleanDoc.texts,
        });
        writeDrawing({ strokes, shapes: cleanDoc.shapes, texts: cleanDoc.texts });
      },
    },
  ),
);

useCanvasStore.subscribe((state, prev) => {
  if (state.strokes === prev.strokes && state.shapes === prev.shapes && state.texts === prev.texts) return;
  scheduleDrawingSave();
});

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    if (!drawingTimer) return;
    clearTimeout(drawingTimer);
    drawingTimer = undefined;
    const { strokes, shapes, texts } = useCanvasStore.getState();
    writeDrawing({ strokes, shapes, texts });
  });
}
