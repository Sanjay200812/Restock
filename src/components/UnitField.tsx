import { t } from '../lib/i18n';
import { UNITS } from '../lib/format';

/**
 * Unit picker: a fixed list (pack, kg, box…), so a quantity always reads
 * clearly for the seller and the buyer: "3 packs", "2 kg". Pack size goes in
 * the item name, e.g. "Chocolates (56 per pack)".
 */
export function UnitField({ id, value, onChange, disabled }: { id: string; value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const v = value.trim();
  const listed = UNITS.includes(v.toLowerCase());
  return (
    <select id={id} value={listed ? v.toLowerCase() : v} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
      <option value="">{t('Choose…')}</option>
      {UNITS.map((u) => (
        <option key={u} value={u}>{t(u)}</option>
      ))}
      {/* An older listing may use a unit that is not in the list. */}
      {v && !listed && <option value={v}>{v}</option>}
    </select>
  );
}
