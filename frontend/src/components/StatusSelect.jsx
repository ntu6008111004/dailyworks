import React, { useCallback, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { OptionMenu } from './OptionMenu';
import { getStatusStyle, statusOptions } from '../utils/statusStyles';

const PILL = 'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-semibold';

export const StatusPill = ({ status }) => {
  const style = getStatusStyle(status);
  return (
    <span className={`${PILL} ${style.pill}`}>
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: style.color }} />
      {status}
    </span>
  );
};

/** A status pill that opens a list to change the status. */
export const StatusSelect = ({ status, statuses, onChange, readOnly = false }) => {
  const [isOpen, setIsOpen] = useState(false);
  const buttonRef = useRef(null);
  const close = useCallback(() => setIsOpen(false), []);
  if (readOnly) return <StatusPill status={status} />;

  const style = getStatusStyle(status);
  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={`สถานะ: ${status} กดเพื่อเปลี่ยน`}
        onClick={(event) => { event.stopPropagation(); setIsOpen((current) => !current); }}
        className={`${PILL} cursor-pointer outline-none transition hover:brightness-95 focus-visible:ring-4 focus-visible:ring-blue-500/20 ${style.pill}`}
      >
        <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: style.color }} />
        {status}
        <ChevronDown size={14} className={`shrink-0 opacity-70 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
      </button>
      {isOpen && (
        <OptionMenu
          anchorRef={buttonRef}
          options={statusOptions(statuses)}
          value={status}
          onSelect={(next) => { if (next !== status) onChange(next); }}
          onClose={close}
          searchable={false}
          minWidth={184}
          label="เปลี่ยนสถานะ"
        />
      )}
    </>
  );
};
