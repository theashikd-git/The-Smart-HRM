export function Logo({ size = 56, light = false }: { size?: number; light?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="Smart HRM logo">
        <rect width="64" height="64" rx="16" fill={light ? '#ffffff' : '#059669'} />
        <path d="M26 14h12v12h12v12H38v12H26V38H14V26h12z" fill={light ? '#059669' : '#ffffff'} />
      </svg>
      <span className={`text-2xl font-bold tracking-tight ${light ? 'text-white' : 'text-brand-700'}`}>Smart HRM</span>
    </div>
  );
}
