import { useEffect, useState } from 'react';

/** Campo para digitar a cor em código hex (#1E222D ou 1e222d; #abc também vale). */
export function normalizeHex(text: string): string | null {
  const raw = text.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(raw)) return `#${raw.split('').map((c) => c + c).join('')}`.toLowerCase();
  if (/^[0-9a-f]{6}$/i.test(raw)) return `#${raw}`.toLowerCase();
  return null;
}

export default function HexInput({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  const [text, setText] = useState(value.toUpperCase());
  useEffect(() => { setText(value.toUpperCase()); }, [value]);
  const valid = normalizeHex(text) !== null;
  const commit = () => { const hex = normalizeHex(text); if (hex) onChange(hex); else setText(value.toUpperCase()); };
  return (
    <input className={`hex-input ${valid ? '' : 'bad'}`} aria-label={`${label} (hex)`} value={text} maxLength={7} spellCheck={false}
      onChange={(event) => { setText(event.target.value); const hex = normalizeHex(event.target.value); if (hex) onChange(hex); }}
      onBlur={commit} onKeyDown={(event) => { if (event.key === 'Enter') { commit(); (event.target as HTMLInputElement).blur(); } }} />
  );
}
