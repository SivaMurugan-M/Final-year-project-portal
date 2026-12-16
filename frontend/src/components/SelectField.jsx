import { ChevronDown } from 'lucide-react';

/**
 * Consistent, accessible styled select dropdown with custom chevron alignment.
 */
export default function SelectField({
  id,
  value,
  onChange,
  disabled = false,
  hasError = false,
  className = '',
  wrapperClassName = '',
  children,
  ...rest
}) {
  const borderClasses = hasError
    ? 'border-red-400 focus:border-red-500 focus:ring-red-200'
    : 'border-slate-300 hover:border-slate-400 focus:border-navy-600 focus:ring-navy-100';

  return (
    <div className={`relative ${wrapperClassName}`}>
      <select
        id={id}
        value={value}
        onChange={onChange}
        disabled={disabled}
        className={`h-10 w-full appearance-none rounded-lg border bg-white pl-3.5 pr-9 text-sm font-medium text-slate-800 transition-colors focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400 ${borderClasses} ${className}`}
        {...rest}
      >
        {children}
      </select>
      <ChevronDown
        className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
        aria-hidden="true"
      />
    </div>
  );
}
