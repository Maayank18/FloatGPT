import { DROP_CARD_H, DROP_CARD_W, DropAction, DropItem, actionLabel, actionsFor } from '../../orb/floatDrop';

export function FloatDropMenu({
  item,
  busy,
  note,
  onAction,
  onClose,
}: {
  item: DropItem;
  busy: DropAction | '';
  note: string;
  onAction: (action: DropAction) => void;
  onClose: () => void;
}) {
  const actions = actionsFor(item.kind);
  return (
    <div className="w-[210px] rounded-2xl border border-card-border bg-panel p-2">
      <div className="flex items-center gap-2 px-1.5 pb-1.5">
        <p className="min-w-0 flex-1 truncate text-[11px] font-medium text-text-primary">{item.name}</p>
        <button
          type="button"
          onClick={onClose}
          className="flex h-5 w-5 items-center justify-center rounded-full text-[12px] text-text-muted hover:bg-panel-hover hover:text-text-primary"
          aria-label="Close the drop menu"
        >
          ×
        </button>
      </div>
      <div className="flex flex-col gap-1">
        {actions.map((action) => (
          <button
            key={action}
            type="button"
            disabled={busy !== ''}
            onClick={() => onAction(action)}
            className="rounded-lg px-2.5 py-1.5 text-left text-[12px] font-medium text-text-primary hover:bg-panel-hover disabled:opacity-60"
          >
            {busy === action ? 'Working…' : actionLabel(action)}
          </button>
        ))}
      </div>
      {note && <p className="px-1.5 pt-1.5 text-[10px] leading-snug text-text-secondary">{note}</p>}
    </div>
  );
}

export function FloatDropCard({
  title,
  text,
  pending,
  onClose,
}: {
  title: string;
  text: string;
  pending: boolean;
  onClose: () => void;
}) {
  return (
    <div
      className="flex flex-col rounded-2xl border border-card-border bg-panel p-2.5"
      style={{ width: DROP_CARD_W, height: DROP_CARD_H }}
    >
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 truncate text-[11px] font-medium text-text-primary">{title}</p>
        <button
          type="button"
          onClick={onClose}
          className="flex h-5 w-5 items-center justify-center rounded-full text-[12px] text-text-muted hover:bg-panel-hover hover:text-text-primary"
          aria-label="Close the brief"
        >
          ×
        </button>
      </div>
      <div
        className="drop-brief-scroll mt-1.5 min-h-0 flex-1 overflow-y-auto overscroll-contain whitespace-pre-line text-[12px] leading-snug text-text-primary"
        onWheel={(event) => event.stopPropagation()}
      >
        {pending ? 'Reading…' : text}
      </div>
    </div>
  );
}
