import React from 'react';
import { formatRupiahInput } from '../utils/accountingUtils';

interface RupiahInputProps {
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  placeholder?: string;
  className?: string;
  id?: string;
}

const RupiahInput: React.FC<RupiahInputProps> = ({
  value,
  onChange,
  required,
  placeholder = '0',
  className,
  id,
}) => (
  <div className={`rupiah-input-wrap ${className || ''}`}>
    <span className="rupiah-prefix">Rp</span>
    <input
      id={id}
      type="text"
      inputMode="numeric"
      className="rupiah-input"
      value={value}
      placeholder={placeholder}
      required={required}
      onChange={(e) => onChange(formatRupiahInput(e.target.value))}
    />
  </div>
);

export default RupiahInput;
