import React, { useState } from 'react';

interface WorkspaceApprovalCardProps {
  tool: string;
  summary: string;
  args: Record<string, unknown>;
}

export function WorkspaceApprovalCard({ tool, summary, args }: WorkspaceApprovalCardProps) {
  const [note, setNote] = useState('');
  const [done, setDone] = useState(false);

  const confirm = async () => {
    const api = window.electronAPI?.mcp;
    if (!api) {
      setNote('This runs in the desktop app.');
      setDone(true);
      return;
    }
    const result = await api.executeWorkspaceTool(tool, args, true);
    setDone(true);
    setNote(result?.text || result?.error || 'Held.');
  };

  return (
    <div className="rounded-xl border border-card-border bg-card px-3 py-2.5">
      <p className="text-[11px] leading-relaxed text-text-secondary">{summary}</p>
      {!done && (
        <div className="mt-2 flex gap-2">
          <button type="button" onClick={confirm} className="rounded-lg bg-accent px-2.5 py-1 text-[11px] font-semibold text-white">Confirm</button>
          <button type="button" onClick={() => { setDone(true); setNote('Left it alone.'); }} className="rounded-lg px-2.5 py-1 text-[11px] font-semibold text-text-secondary">Cancel</button>
        </div>
      )}
      {note && <p className="mt-2 text-[11px] text-text-primary">{note}</p>}
    </div>
  );
}
