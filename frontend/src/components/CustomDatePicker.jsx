import React from 'react';
import DatePicker, { registerLocale } from 'react-datepicker';
import 'react-datepicker/dist/react-datepicker.css';
import { Calendar, X } from 'lucide-react';
import { format } from 'date-fns';
import { th } from 'date-fns/locale';

registerLocale('th', th);

// Create a custom input to allow full width styling including the icon and clear button
const CustomInput = React.forwardRef(({ value, onClick, onClear, className, placeholder, disabled, narrowing, ariaLabel }, ref) => (
  <div className="relative w-full" ref={ref}>
    <input
      value={value}
      onClick={onClick}
      onKeyDown={(event) => { if (event.key === 'Enter' || event.key === 'ArrowDown') { event.preventDefault(); onClick?.(event); } }}
      readOnly
      disabled={disabled}
      aria-label={ariaLabel}
      className={`min-h-[42px] w-full rounded-xl border py-2 pl-3 pr-9 text-sm font-medium outline-none transition-colors placeholder:font-normal placeholder:text-slate-500 focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10
        ${disabled ? 'cursor-not-allowed border-slate-200 bg-slate-50 text-slate-500' : `cursor-pointer ${narrowing ? 'border-blue-400 bg-blue-50 text-blue-800' : 'border-slate-300 bg-white text-slate-900 hover:border-slate-400'}`}
        ${className || ''}`}
      placeholder={placeholder || 'วว/ดด/ปปปป'}
    />
    {value && onClear && !disabled ? (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onClear();
        }}
        className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-red-600"
        title="ล้างวันที่"
        aria-label="ล้างวันที่"
      >
        <X size={14} />
      </button>
    ) : (
      <Calendar size={16} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-500" />
    )}
  </div>
));

// The calendar is rendered on <body> (portalId), so a table, filter panel or
// scrolling popup never clips it. popperPlacement ('bottom-start' /
// 'bottom-end') keeps it on screen under a half-width field. clearable={false}
// is for dates a form cannot be without; `filter` tints the field when set.
export const CustomDatePicker = ({ selectedDate, value, onChange, label, ariaLabel, required, className, placeholder, disabled = false, clearable = true, filter = false, maxDate, portalId = 'app-date-portal', popperPlacement = 'bottom-start' }) => {
  // Use 'value' if 'selectedDate' is not provided (for compatibility)
  const activeDate = selectedDate || value;

  // activeDate should be in 'yyyy-mm-dd' format or a Date object
  let dateObj = null;
  if (activeDate) {
    if (typeof activeDate === 'string') {
      if (activeDate.includes('T')) {
        // Let JS handle full ISO strings from the backend
        dateObj = new Date(activeDate);
      } else {
        const parts = activeDate.split('-');
        if (parts.length === 3) {
          // Parse as local date to avoid timezone offset issues for 'yyyy-mm-dd' strings
          dateObj = new Date(parts[0], parts[1] - 1, parts[2]);
        } else {
          dateObj = new Date(activeDate);
        }
      }
    } else {
      dateObj = activeDate;
    }
  }

  const handleChange = (date) => {
    if (date) {
      // Formats to 'yyyy-MM-dd' to keep backward compatibility with db storage
      const defaultFormat = format(date, 'yyyy-MM-dd');
      onChange(defaultFormat);
    } else {
      onChange('');
    }
  };

  const handleClear = () => {
    onChange('');
  };

  return (
    <div className={`w-full ${className || ''}`}>
      {label && (
        <span className="mb-1.5 block text-sm font-semibold text-slate-700">
          {label} {required && <span className="text-red-500">*</span>}
        </span>
      )}
      <DatePicker
        selected={dateObj}
        onChange={handleChange}
        dateFormat="dd/MM/yyyy"
        locale="th"
        disabled={disabled}
        maxDate={maxDate ? new Date(`${maxDate}T00:00:00`) : undefined}
        customInput={
          <CustomInput
            placeholder={placeholder}
            narrowing={filter && Boolean(activeDate)}
            ariaLabel={ariaLabel || label || placeholder}
            onClear={clearable ? handleClear : undefined}
          />
        }
        portalId={portalId}
        popperPlacement={popperPlacement}
        wrapperClassName="w-full"
        showMonthDropdown
        showYearDropdown
        dropdownMode="select"
      />
    </div>
  );
};
