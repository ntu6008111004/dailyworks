import React, { useCallback, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { OptionMenu } from './OptionMenu';

/**
 * Standard dropdown. `neutralValue` is the "show everything" choice of a filter:
 * the field turns blue whenever something else is picked, so it is obvious
 * which filters are narrowing the page.
 */
export const CustomSelect = ({
  value,
  onChange,
  options,
  placeholder = 'เลือก...',
  className = '',
  label = '',
  ariaLabel = '',
  searchable,
  disabled = false,
  neutralValue,
  menuMinWidth,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const buttonRef = useRef(null);
  const close = useCallback(() => setIsOpen(false), []);

  // A field that becomes read-only while open hides its list at once.
  const open = isOpen && !disabled;

  const selectedOption = options.find((option) => (
    option !== null && typeof option === 'object' ? option.value === value : option === value
  ));
  const isObject = selectedOption !== null && typeof selectedOption === 'object';
  const displayLabel = selectedOption === undefined ? placeholder : (isObject ? selectedOption.label : selectedOption);
  const color = isObject ? selectedOption.color : null;
  const narrowing = neutralValue !== undefined && value !== neutralValue;

  const stateClass = disabled
    ? 'cursor-not-allowed border-slate-200 bg-slate-50 text-slate-500'
    : open
      ? 'border-blue-500 bg-white ring-4 ring-blue-500/10'
      : narrowing
        ? 'border-blue-400 bg-blue-50 text-blue-800 hover:border-blue-500'
        : 'border-slate-300 bg-white hover:border-slate-400';

  return (
    <div className={`relative ${className}`}>
      {label && <span className="mb-1.5 block text-sm font-semibold text-slate-700">{label}</span>}
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label || ariaLabel ? `${label || ariaLabel}: ${displayLabel}` : undefined}
        onClick={() => setIsOpen((current) => !current)}
        onKeyDown={(event) => {
          if (!open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
            event.preventDefault();
            setIsOpen(true);
          }
        }}
        className={`flex min-h-[42px] w-full items-center gap-2 rounded-xl border px-3 py-2 text-left text-sm outline-none transition-colors focus-visible:border-blue-500 focus-visible:ring-4 focus-visible:ring-blue-500/10 ${stateClass}`}
      >
        {color && <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />}
        <span className={`min-w-0 flex-1 truncate ${selectedOption === undefined ? 'text-slate-500' : 'font-medium'}`}>{displayLabel}</span>
        <ChevronDown size={16} className={`shrink-0 text-slate-500 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <OptionMenu
          anchorRef={buttonRef}
          options={options}
          value={value}
          onSelect={onChange}
          onClose={close}
          searchable={searchable}
          minWidth={menuMinWidth}
          label={label || ariaLabel}
        />
      )}
    </div>
  );
};
