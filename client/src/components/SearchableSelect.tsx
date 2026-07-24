import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './SearchableSelect.css';

export interface SearchableSelectOption {
  value: string;
  label: string;
}

interface SearchableSelectProps {
  options: SearchableSelectOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  disabled?: boolean;
  required?: boolean;
  id?: string;
  className?: string;
  emptyMessage?: string;
  allowClear?: boolean;
}

interface DropdownPosition {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
  placement: 'bottom' | 'top';
}

const normalize = (value: string) =>
  String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

const SearchableSelect: React.FC<SearchableSelectProps> = ({
  options,
  value,
  onChange,
  placeholder = 'Pilih…',
  searchPlaceholder = 'Cari…',
  disabled = false,
  required = false,
  id,
  className = '',
  emptyMessage = 'Tidak ada hasil',
  allowClear = true,
}) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [position, setPosition] = useState<DropdownPosition | null>(null);

  const selected = useMemo(
    () => options.find((option) => option.value === value) || null,
    [options, value]
  );

  const filtered = useMemo(() => {
    const q = normalize(query).trim();
    if (!q) return options;
    return options.filter(
      (option) =>
        normalize(option.label).includes(q) || normalize(option.value).includes(q)
    );
  }, [options, query]);

  const updatePosition = () => {
    const trigger = triggerRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const viewportPadding = 8;
    const gap = 4;
    const preferredMaxHeight = 280;
    const spaceBelow = window.innerHeight - rect.bottom - viewportPadding - gap;
    const spaceAbove = rect.top - viewportPadding - gap;
    const placeTop = spaceBelow < 160 && spaceAbove > spaceBelow;
    const available = placeTop ? spaceAbove : spaceBelow;
    const maxHeight = Math.max(120, Math.min(preferredMaxHeight, available));
    const minWidth = className.includes('compact') ? 220 : rect.width;
    const width = Math.max(rect.width, minWidth);
    let left = rect.left;
    if (left + width > window.innerWidth - viewportPadding) {
      left = Math.max(viewportPadding, window.innerWidth - width - viewportPadding);
    }

    setPosition({
      top: placeTop ? rect.top - gap : rect.bottom + gap,
      left,
      width,
      maxHeight,
      placement: placeTop ? 'top' : 'bottom',
    });
  };

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }
    updatePosition();
  }, [open, filtered.length, query, className]);

  useEffect(() => {
    if (!open) return;

    const handleReposition = () => updatePosition();
    window.addEventListener('resize', handleReposition);
    // Capture scroll from any ancestor so position stays aligned
    window.addEventListener('scroll', handleReposition, true);

    return () => {
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open, className]);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (rootRef.current?.contains(target)) return;
      if (dropdownRef.current?.contains(target)) return;
      setOpen(false);
      setQuery('');
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  useEffect(() => {
    if (open) {
      setTimeout(() => searchRef.current?.focus(), 0);
    }
  }, [open]);

  const handleSelect = (nextValue: string) => {
    onChange(nextValue);
    setOpen(false);
    setQuery('');
  };

  const dropdown =
    open && !disabled && position
      ? createPortal(
          <div
            ref={dropdownRef}
            className={`searchable-select-dropdown searchable-select-dropdown-portal ${
              position.placement === 'top' ? 'is-top' : 'is-bottom'
            }`}
            role="listbox"
            style={{
              top: position.placement === 'top' ? 'auto' : `${position.top}px`,
              bottom:
                position.placement === 'top'
                  ? `${window.innerHeight - position.top}px`
                  : 'auto',
              left: `${position.left}px`,
              width: `${position.width}px`,
              maxHeight: `${position.maxHeight}px`,
            }}
          >
            <div className="searchable-select-search">
              <input
                ref={searchRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setOpen(false);
                    setQuery('');
                  }
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (filtered.length > 0) {
                      handleSelect(filtered[0].value);
                    }
                  }
                }}
              />
            </div>
            <div className="searchable-select-options">
              {allowClear && (
                <button
                  type="button"
                  className={`searchable-select-option is-clear ${!value ? 'is-active' : ''}`}
                  onClick={() => handleSelect('')}
                >
                  {placeholder}
                </button>
              )}
              {filtered.length === 0 ? (
                <div className="searchable-select-empty">{emptyMessage}</div>
              ) : (
                filtered.map((option) => (
                  <button
                    type="button"
                    key={option.value}
                    className={`searchable-select-option ${
                      option.value === value ? 'is-active' : ''
                    }`}
                    onClick={() => handleSelect(option.value)}
                  >
                    {option.label}
                  </button>
                ))
              )}
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div
      ref={rootRef}
      className={`searchable-select ${open ? 'is-open' : ''} ${disabled ? 'is-disabled' : ''} ${className}`}
    >
      {required && (
        <input
          tabIndex={-1}
          className="searchable-select-required"
          value={value}
          required
          onChange={() => {}}
          aria-hidden="true"
        />
      )}
      <button
        ref={triggerRef}
        type="button"
        id={id}
        className={`searchable-select-trigger ${!selected ? 'is-placeholder' : ''}`}
        onClick={() => {
          if (disabled) return;
          setOpen((prev) => !prev);
          setQuery('');
        }}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="searchable-select-value">
          {selected ? selected.label : placeholder}
        </span>
        <span className="searchable-select-caret">▾</span>
      </button>
      {dropdown}
    </div>
  );
};

export default SearchableSelect;
