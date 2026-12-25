import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Search } from 'lucide-react';

const MENU_GAP = 6;
const SCREEN_MARGIN = 8;
const MAX_HEIGHT = 390;
// Lists longer than this get a search box unless the field turns it off.
const SEARCH_THRESHOLD = 8;

const normalizeOption = (option) => (option !== null && typeof option === 'object'
  ? { ...option, label: String(option.label ?? option.value ?? '') }
  : { value: option, label: String(option) });

// On a phone the on-screen keyboard shrinks the visual viewport, not the
// window, so the menu is placed inside what the person can actually see.
const getViewport = () => ({
  width: window.innerWidth,
  height: window.visualViewport?.height || window.innerHeight,
});

function measureMenu(anchor, minWidth) {
  const rect = anchor.getBoundingClientRect();
  const viewport = getViewport();
  const below = viewport.height - rect.bottom - MENU_GAP - SCREEN_MARGIN;
  const above = rect.top - MENU_GAP - SCREEN_MARGIN;
  const dropUp = below < 240 && above > below;
  const width = Math.min(Math.max(rect.width, minWidth), viewport.width - SCREEN_MARGIN * 2);
  const left = Math.min(Math.max(rect.left, SCREEN_MARGIN), viewport.width - SCREEN_MARGIN - width);
  return {
    position: 'fixed',
    left,
    width,
    maxHeight: Math.max(160, Math.min(MAX_HEIGHT, dropUp ? above : below)),
    ...(dropUp ? { bottom: window.innerHeight - rect.top + MENU_GAP } : { top: rect.bottom + MENU_GAP }),
    zIndex: 999999,
  };
}

/**
 * The list behind every dropdown (CustomSelect, StatusSelect). Rendered on
 * <body>, so a table or a scrolling popup can never cut it off.
 */
export const OptionMenu = ({ anchorRef, options, value, onSelect, onClose, searchable, minWidth = 200, label }) => {
  const menuRef = useRef(null);
  const searchRef = useRef(null);
  const listId = useId();
  const [style, setStyle] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');

  const items = useMemo(() => options.map(normalizeOption), [options]);
  const showSearch = searchable ?? items.length > SEARCH_THRESHOLD;
  const shown = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return term ? items.filter((item) => item.label.toLowerCase().includes(term)) : items;
  }, [items, searchTerm]);
  const [activeIndex, setActiveIndex] = useState(() => Math.max(0, items.findIndex((item) => item.value === value)));

  useLayoutEffect(() => {
    if (anchorRef.current) setStyle(measureMenu(anchorRef.current, minWidth));
  }, [anchorRef, minWidth]);

  // Follow the field while the page moves; close once it has left the screen.
  useEffect(() => {
    const follow = (event) => {
      // A resize comes from the window itself, which is not a DOM node.
      if (event.target instanceof Node && menuRef.current?.contains(event.target)) return;
      const anchor = anchorRef.current;
      if (!anchor) return;
      const rect = anchor.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > window.innerHeight) onClose();
      else setStyle(measureMenu(anchor, minWidth));
    };
    window.addEventListener('scroll', follow, true);
    window.addEventListener('resize', follow);
    window.visualViewport?.addEventListener('resize', follow);
    return () => {
      window.removeEventListener('scroll', follow, true);
      window.removeEventListener('resize', follow);
      window.visualViewport?.removeEventListener('resize', follow);
    };
  }, [anchorRef, minWidth, onClose]);

  useEffect(() => {
    const onPointerDown = (event) => {
      if (menuRef.current?.contains(event.target) || anchorRef.current?.contains(event.target)) return;
      onClose();
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [anchorRef, onClose]);

  // Focus the search box only where there is a real keyboard: on a phone it
  // would pop up over the list every time.
  const ready = style !== null;
  useEffect(() => {
    if (!ready) return;
    const hasKeyboard = window.matchMedia?.('(pointer: fine)').matches ?? true;
    const target = showSearch && hasKeyboard ? searchRef.current : menuRef.current;
    target?.focus({ preventScroll: true });
  }, [ready, showSearch]);

  useEffect(() => {
    if (!ready) return;
    menuRef.current?.querySelector('[data-active="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [ready, activeIndex]);

  const choose = useCallback((item) => {
    onSelect(item.value);
    onClose();
    anchorRef.current?.focus?.({ preventScroll: true });
  }, [anchorRef, onClose, onSelect]);

  const handleKeyDown = (event) => {
    const last = shown.length - 1;
    if (event.key === 'Escape') {
      // Only the list closes, not the popup it was opened from.
      event.preventDefault();
      event.stopPropagation();
      onClose();
      anchorRef.current?.focus?.({ preventScroll: true });
    } else if (event.key === 'Tab') {
      onClose();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((index) => (index >= last ? 0 : index + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((index) => (index <= 0 ? Math.max(0, last) : index - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (shown[activeIndex]) choose(shown[activeIndex]);
    }
  };

  if (!ready) return null;

  return createPortal(
    <div
      ref={menuRef}
      tabIndex={-1}
      style={style}
      onKeyDown={handleKeyDown}
      // Portal clicks still bubble through React; a card or row that opens on
      // click must not react to picking an option.
      onClick={(event) => event.stopPropagation()}
      className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl shadow-slate-900/10 outline-none"
    >
      {showSearch && (
        <div className="relative shrink-0 border-b border-slate-100 p-2">
          <Search size={16} className="pointer-events-none absolute left-5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            ref={searchRef}
            type="text"
            value={searchTerm}
            onChange={(event) => { setSearchTerm(event.target.value); setActiveIndex(0); }}
            placeholder="พิมพ์เพื่อค้นหา..."
            aria-label="ค้นหาในรายการ"
            aria-controls={listId}
            className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm text-slate-900 outline-none focus:border-blue-500 focus:bg-white"
          />
        </div>
      )}
      <div id={listId} role="listbox" aria-label={label || 'ตัวเลือก'} className="custom-scrollbar min-h-0 flex-1 overflow-y-auto p-1.5">
        {shown.length === 0 && <p className="px-3 py-5 text-center text-sm text-slate-500">ไม่พบรายการที่ค้นหา</p>}
        {shown.map((item, index) => {
          const selected = item.value === value;
          return (
            <button
              key={`${item.value}-${index}`}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={selected}
              data-active={index === activeIndex}
              onMouseMove={() => { if (index !== activeIndex) setActiveIndex(index); }}
              onClick={() => choose(item)}
              className={`flex min-h-10 w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm ${index === activeIndex ? 'bg-slate-100' : ''} ${selected ? 'font-semibold text-blue-700' : 'text-slate-800'}`}
            >
              {item.color && <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: item.color }} />}
              <span className="min-w-0 flex-1 break-words">{item.label}</span>
              {item.hint !== undefined && <span className="shrink-0 text-xs font-normal text-slate-500">{item.hint}</span>}
              {selected && <Check size={16} className="shrink-0 text-blue-600" />}
            </button>
          );
        })}
      </div>
    </div>,
    document.body,
  );
};
