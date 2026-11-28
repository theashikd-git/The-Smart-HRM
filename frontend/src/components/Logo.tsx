export function Logo({ size = 56, light = false, showText = true }: { size?: number; light?: boolean; showText?: boolean }) {
  return (
    <div className="flex shrink-0 items-center gap-2.5">
      <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="Smart HRM logo" className="shrink-0">
        <rect width="64" height="64" rx="16" fill={light ? '#ffffff' : '#059669'} />
        <path d="M26 14h12v12h12v12H38v12H26V38H14V26h12z" fill={light ? '#059669' : '#ffffff'} />
      </svg>
      {showText && (
        <span
          className={`whitespace-nowrap font-bold leading-none tracking-tight ${light ? 'text-white' : 'text-brand-700'}`}
          style={{ fontSize: Math.round(size * 0.5) }}
        >
          Smart HRM
        </span>
      )}
    </div>
  );
}
