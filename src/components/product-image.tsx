import { Logo } from "@/components/logo";

type ProductImageProps = {
  src: string;
  alt: string;
  className?: string;
  eager?: boolean;
};

export function ProductImage({ src, alt, className = "", eager = false }: ProductImageProps) {
  if (!src) {
    return (
      <div
        className={`flex items-center justify-center bg-sage ${className}`}
        role="img"
        aria-label={alt}
      >
        <Logo href={undefined} compact />
      </div>
    );
  }
  return (
    // Local bundled SVG or validated upload; plain img avoids remote loader config.
    <img
      src={src}
      alt={alt}
      className={className}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
    />
  );
}
