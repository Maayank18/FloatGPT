import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { FEATURE_FLAGS } from '../../config/featureFlags';
import { simplifyPoints } from './canvasInk';
import { 
  CanvasTool, 
  ShapeType, 
  DrawingStroke, 
  ShapeElement, 
  TextElement, 
  CanvasHistoryItem 
} from './drawingTypes';

interface CanvasState {
  isOpen: boolean;
  tool: CanvasTool;
  shape: ShapeType;
  color: string;
  size: number;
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
  setColor: (color: string) => void;
  setSize: (size: number) => void;
  setStrokes: (strokes: DrawingStroke[] | ((prev: DrawingStroke[]) => DrawingStroke[])) => void;
  setShapes: (shapes: ShapeElement[] | ((prev: ShapeElement[]) => ShapeElement[])) => void;
  setTexts: (texts: TextElement[] | ((prev: TextElement[]) => TextElement[])) => void;
  commitStroke: (stroke: DrawingStroke) => void;
  commitShape: (shape: ShapeElement) => void;
  commitText: (text: TextElement) => void;
  replaceDrawing: (next: { strokes?: DrawingStroke[]; shapes?: ShapeElement[]; texts?: TextElement[] }) => void;
  pushHistory: () => void;
  undo: () => void;
  redo: () => void;
  clear: () => void;
  
  // Callbacks for save and snip triggers
  onSaveTrigger?: () => void;
  onSnipTrigger?: () => void;
  registerSaveTrigger: (fn: () => void) => void;
  registerSnipTrigger: (fn: () => void) => void;
}

const HISTORY_CAP = 25;
const DRAWING_CAP = 80;
const DRAWING_KEY = 'floatgpt-canvas-drawing';

let drawingTimer: ReturnType<typeof setTimeout> | undefined;

function readDrawing(): { strokes: DrawingStroke[]; shapes: ShapeElement[]; texts: TextElement[] } | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(DRAWING_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { strokes?: DrawingStroke[]; shapes?: ShapeElement[]; texts?: TextElement[] };
    return {
      strokes: Array.isArray(parsed.strokes) ? parsed.strokes : [],
      shapes: Array.isArray(parsed.shapes) ? parsed.shapes : [],
      texts: Array.isArray(parsed.texts) ? parsed.texts : [],
    };
  } catch {
    return null;
  }
}

function writeDrawing(state: { strokes: DrawingStroke[]; shapes: ShapeElement[]; texts: TextElement[] }) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(DRAWING_KEY, JSON.stringify({
      strokes: state.strokes.slice(-DRAWING_CAP),
      shapes: state.shapes.slice(-DRAWING_CAP),
      texts: state.texts.slice(-DRAWING_CAP),
    }));
  } catch { /* a full disk should not freeze the pen */ }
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

function remember(state: CanvasState) {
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
    history: [...state.history.slice(-(HISTORY_CAP - 1)), remember(state)],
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
      try { localStorage.setItem(name, value); } catch { /* a full disk should not freeze the pen */ }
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
      color: '#06b6d4', // Electric Cyan
      size: 5,
      strokes: savedDrawing?.strokes ?? [],
      shapes: savedDrawing?.shapes ?? [],
      texts: savedDrawing?.texts ?? [],
      history: [],
      redoStack: [],

      setOpen: (open) => set({ isOpen: FEATURE_FLAGS.screenCanvas ? open : false }),
      toggleOpen: () => set((s) => ({ isOpen: FEATURE_FLAGS.screenCanvas ? !s.isOpen : false })),
      setTool: (tool) => set({ tool }),
      setShape: (shape) => set({ shape }),
      setColor: (color) => set({ color }),
      setSize: (size) => set({ size }),

      setStrokes: (action) => set((s) => ({
        strokes: typeof action === 'function' ? action(s.strokes) : action
      })),

      setShapes: (action) => set((s) => ({
        shapes: typeof action === 'function' ? action(s.shapes) : action
      })),

      setTexts: (action) => set((s) => ({
        texts: typeof action === 'function' ? action(s.texts) : action
      })),

      commitStroke: (stroke) => set((s) => withHistory(s, {
        strokes: [...s.strokes, stroke].slice(-DRAWING_CAP),
      })),

      commitShape: (shape) => set((s) => withHistory(s, {
        shapes: [...s.shapes, shape].slice(-DRAWING_CAP),
      })),

      commitText: (text) => set((s) => withHistory(s, {
        texts: [...s.texts, text].slice(-DRAWING_CAP),
      })),

      replaceDrawing: (next) => set((s) => withHistory(s, {
        strokes: next.strokes?.slice(-DRAWING_CAP),
        shapes: next.shapes?.slice(-DRAWING_CAP),
        texts: next.texts?.slice(-DRAWING_CAP),
      })),

      pushHistory: () => {
        const state = get();
        set({
          history: [...state.history.slice(-(HISTORY_CAP - 1)), remember(state)],
          redoStack: []
        });
      },

      undo: () => {
        const { history, strokes, shapes, texts, redoStack } = get();
        if (history.length === 0) return;
        const last = history[history.length - 1];
        set({
          redoStack: [...redoStack, { strokes, shapes, texts }],
          strokes: last.strokes,
          shapes: last.shapes,
          texts: last.texts,
          history: history.slice(0, -1)
        });
      },

      redo: () => {
        const { redoStack, strokes, shapes, texts, history } = get();
        if (redoStack.length === 0) return;
        const next = redoStack[redoStack.length - 1];
        set({
          history: [...history, { strokes, shapes, texts }],
          strokes: next.strokes,
          shapes: next.shapes,
          texts: next.texts,
          redoStack: redoStack.slice(0, -1)
        });
      },

      clear: () => {
        const state = get();
        if (state.strokes.length === 0 && state.shapes.length === 0 && state.texts.length === 0) return;
        set(withHistory(state, { strokes: [], shapes: [], texts: [] }));
      },

      registerSaveTrigger: (fn) => set({ onSaveTrigger: fn }),
      registerSnipTrigger: (fn) => set({ onSnipTrigger: fn }),
    }),
    {
      name: 'floatgpt-canvas-storage',
      storage: canvasStorage,
      partialize: (state) => ({
        tool: state.tool,
        shape: state.shape,
        color: state.color,
        size: state.size,
      }),
      onRehydrateStorage: () => (state) => {
        if (!state) return;
        const strokes = (state.strokes ?? []).slice(-DRAWING_CAP).map((stroke) => {
          if (!stroke?.points || stroke.points.length < 3) return stroke;
          const points = simplifyPoints(stroke.points, 1.5);
          return points.length === stroke.points.length ? stroke : { ...stroke, points };
        });
        const shapes = (state.shapes ?? []).slice(-DRAWING_CAP);
        const texts = (state.texts ?? []).slice(-DRAWING_CAP);
        useCanvasStore.setState({ strokes, shapes, texts });
        writeDrawing({ strokes, shapes, texts });
      },
    }
  )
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
