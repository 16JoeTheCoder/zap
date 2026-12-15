// ZAP mark: volt tile with a "Z" drawn as a PCB trace between two solder pads.
export function ZapGlyph({ size = 28, className = '' }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={className} aria-hidden>
      <rect width="64" height="64" rx="14" fill="#E4FF3D" />
      <path d="M20 18h22L24 46h20" fill="none" stroke="#0A0B0F" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="20" cy="18" r="5" fill="#0A0B0F" />
      <circle cx="44" cy="46" r="5" fill="#0A0B0F" />
    </svg>
  );
}

export function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5 select-none" aria-label="ZAP">
      <ZapGlyph size={26} />
      {!compact && (
        <span className="font-display text-[17px] font-[750] tracking-[-0.02em] leading-none text-ink">ZAP</span>
      )}
    </div>
  );
}
