export type CanvasTool =
  | 'pointer'
  | 'select'
  | 'pen'
  | 'highlighter'
  | 'shape'
  | 'text'
  | 'laser'
  | 'eraser'
  | 'snip';

export type BoardBackdrop = 'transparent' | 'dim' | 'blackboard' | 'whiteboard';

export type ShapeType =
  | 'rectangle'
  | 'rounded_rect'
  | 'circle'
  | 'line'
  | 'dashed_line'
  | 'arrow'
  | 'double_arrow'
  | 'curved_arrow'
  | 'triangle'
  | 'right_triangle'
  | 'star'
  | 'diamond'
  | 'pentagon'
  | 'hexagon'
  | 'octagon'
  | 'cloud'
  | 'speech_bubble'
  | 'database'
  | 'cube'
  | 'server'
  | 'browser'
  | 'phone'
  | 'document'
  | 'folder'
  | 'shield'
  | 'heart'
  | 'bolt'
  | 'check'
  | 'cross'
  | 'user'
  | 'lock'
  | 'bracket'
  | 'custom';

export interface Point {
  x: number;
  y: number;
  /** Normalized stylus/pointer pressure (0..1) or velocity hint. */
  p?: number;
}

export interface DrawingStroke {
  id: string;
  tool: 'pen' | 'highlighter' | 'eraser';
  color: string;
  size: number;
  points: Point[];
  opacity?: number;
  /** Enable tapered calligraphic ink via perfect-freehand (default true for new pen strokes). */
  smoothInk?: boolean;
}

export interface ShapeElement {
  id: string;
  shapeType: ShapeType;
  color: string;
  size: number;
  startPoint: Point;
  endPoint: Point;
  fill?: boolean;
  /** Validated normalized (0..100 viewBox) SVG path string for custom / typed shapes. */
  customPath?: string;
  shapeLabel?: string;
}

export interface TextElement {
  id: string;
  x: number;
  y: number;
  text: string;
  color: string;
  fontSize: number;
  /** High-contrast pill behind text so notes stay readable over any app window. */
  backdrop?: 'pill' | 'none';
  bold?: boolean;
}

export interface CustomShapePreset {
  label: string;
  path: string;
}

export interface CanvasHistoryItem {
  strokes: DrawingStroke[];
  shapes: ShapeElement[];
  texts: TextElement[];
}

export const PRESET_COLORS = [
  { name: 'Electric Cyan', value: '#06b6d4' },
  { name: 'Ink Orange', value: '#ff5a1f' },
  { name: 'Neon Green', value: '#10b981' },
  { name: 'Highlighter Yellow', value: '#facc15' },
  { name: 'Crimson Red', value: '#ef4444' },
  { name: 'Cosmic Purple', value: '#a855f7' },
  { name: 'Pure White', value: '#ffffff' },
  { name: 'Deep Black', value: '#18181b' },
];

export const STROKE_SIZES = [
  { label: 'Fine', value: 2 },
  { label: 'Medium', value: 5 },
  { label: 'Thick', value: 10 },
  { label: 'Bold', value: 18 },
];
