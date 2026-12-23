import Link from "next/link";

type LogoProps = {
  href?: string;
  tone?: "dark" | "light";
  compact?: boolean;
};

export function Logo({ href = "/", tone = "dark", compact = false }: LogoProps) {
  const textColor = tone === "light" ? "text-cream" : "text-ink";
  const mark = (
    <span className="inline-flex items-center gap-2.5">
      <svg viewBox="0 0 40 40" aria-hidden="true" className="h-9 w-9 shrink-0">
        <rect width="40" height="40" rx="12" fill={tone === "light" ? "#fbf8f1" : "#1b2a22"} />
        <path
          d="M9.5 17.5 20 8.5l10.5 9V21h-21z"
          fill={tone === "light" ? "#2f5d50" : "#c85a38"}
        />
        <path
          d="M12.5 23h15v9.5h-4.8V27h-5.4v5.5h-4.8z"
          fill={tone === "light" ? "#1b2a22" : "#fbf8f1"}
        />
        <circle cx="20" cy="15" r="2.4" fill="#e3a84f" />
      </svg>
      {!compact && (
        <span className={`font-display text-[1.55rem] font-semibold leading-none tracking-tight ${textColor}`}>
          ShopKit
        </span>
      )}
    </span>
  );

  if (!href) return mark;
  return (
    <Link href={href} className="focus-ring rounded-xl" aria-label="ShopKit home">
      {mark}
    </Link>
  );
}
