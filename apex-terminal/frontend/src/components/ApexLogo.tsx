/** Marca do Apex no topo: um ícone próprio (pico/"A" formado por velas) que revela o nome ao passar o mouse. */
export default function ApexLogo() {
  return (
    <span className="b-brand apex-logo" title="Apex Terminal" aria-label="Apex Terminal">
      <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
        <defs>
          <linearGradient id="apexg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#1fbf8f" /><stop offset="1" stopColor="#3b8cff" /></linearGradient>
        </defs>
        <rect x="0" y="0" width="24" height="24" rx="7" fill="url(#apexg)" />
        {/* "A" de pico: duas pernas + vela no topo, como um gráfico subindo até o ápice */}
        <path d="M5.2 18.2 L10.6 6.6 Q12 4 13.4 6.6 L18.8 18.2" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M8.6 14.2 H15.4" stroke="#fff" strokeWidth="2" strokeLinecap="round" opacity=".9" />
        <circle cx="12" cy="4.6" r="1.3" fill="#fff" />
      </svg>
      <span className="apex-word">apex</span>
    </span>
  );
}
