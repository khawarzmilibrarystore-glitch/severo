import { useMemo, useState } from 'react';
import { BookOpen } from 'lucide-react';
import { encodeCode128B } from '../lib/barcodeEngine';

export function BarcodeSvg({
  value,
  height = 42,
  showText = true,
}: {
  value: string;
  height?: number;
  showText?: boolean;
}) {
  const { bars, totalWidth } = useMemo(() => encodeCode128B(value), [value]);

  return (
    <div className="inline-flex flex-col items-center bg-white px-2.5 py-1.5 rounded border border-[#302724]/15">
      <svg
        viewBox={`0 0 ${totalWidth} ${height}`}
        className="w-full max-w-[200px]"
        style={{ height: `${height}px` }}
        role="img"
        aria-label={`Barcode ${value}`}
      >
        <rect x={0} y={0} width={totalWidth} height={height} fill="#ffffff" />
        {bars.map((b, i) => (
          <rect key={i} x={b.x} y={0} width={b.width} height={height} fill="#1E1816" />
        ))}
      </svg>
      {showText && <span className="font-mono-tabular text-[11px] tracking-widest text-[#302724] mt-1">{value}</span>}
    </div>
  );
}

export function ProductThumb({
  src,
  alt,
  className = 'w-full h-28',
}: {
  src?: string;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`${className} rounded-lg bg-gradient-to-br from-brand-surface via-brand-surface-light to-brand-muted/35 border border-brand-secondary/25 flex flex-col items-center justify-center p-2 text-center`}
      >
        <BookOpen className="w-6 h-6 text-brand-primary/70 mb-1" />
        <span className="text-[11px] font-medium text-brand-ink/70 line-clamp-2 leading-tight">{alt}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${className} object-cover rounded-lg border border-[#302724]/10`}
    />
  );
}
