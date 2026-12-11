interface PrivilegeMarkProps {
  level: 1 | 2;
}

export default function PrivilegeMark({ level }: PrivilegeMarkProps) {
  const numeral = level === 1 ? 'I' : 'II';
  const className = level === 1
    ? 'privilege-mark privilege-mark--i'
    : 'privilege-mark privilege-mark--ii';

  return (
    <span
      className={className}
      role="img"
      aria-label={`上帝模式特权 ${numeral} 级`}
      title={`上帝模式特权 · ${numeral} 级`}
    >
      <svg
        className="privilege-mark__crown"
        viewBox="0 0 24 24"
        aria-hidden="true"
        focusable="false"
      >
        <path d="M3.5 8.5 8 12l4-7 4 7 4.5-3.5-1.6 9.2H5.1L3.5 8.5Z" />
        <path d="M5.4 20h13.2" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <circle cx="3.5" cy="7.5" r="1.5" />
        <circle cx="12" cy="4" r="1.5" />
        <circle cx="20.5" cy="7.5" r="1.5" />
      </svg>
      <span className="privilege-mark__level">{numeral}</span>
    </span>
  );
}
