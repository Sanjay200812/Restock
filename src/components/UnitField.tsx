import { useState } from 'react';
import { UNITS } from '../lib/format';

/**
 * Unit picker: common units in a list, plus "Other" for anything else
 * (e.g. "pack of 5"). Keeps units as words so quantities read clearly for
 * both the seller and the buyer: "3 packs", "2 kg".
 */
export function UnitField({ id, value, onChange, disabled }: { id: string; value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const known = UNITS.includes(value.trim().toLowerCase());
  const [other, setOther] = useState(value.trim() !== '' && !known);
  const showOther = other || (value.trim() !== '' && !known);
  return (
    <div className="unit-field">
      <select
        id={id}
        value={showOther ? '__other' : value.trim().toLowerCase()}
        disabled={disabled}
        onChange={(e) => {
          if (e.target.value === '__other') {
            setOther(true);
            onChange('');
          } else {
            setOther(false);
            onChange(e.target.value);
          }
        }}
      >
        <option value="">Choose…</option>
        {UNITS.map((u) => (
          <option key={u} value={u}>{u}</option>
        ))}
        <option value="__other">Other…</option>
      </select>
      {showOther && (
        <input
          aria-label="Other unit"
          value={value}
          disabled={disabled}
          maxLength={30}
          placeholder="e.g. pack of 5"
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </div>
  );
}
