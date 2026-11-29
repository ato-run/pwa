type AtoLogoProps = {
  /** Icon size in px. Wordmark size scales proportionally. */
  size?: number;
  className?: string;
  /** Service name shown beside the brand symbol. */
  wordmark?: string;
};

/** The shared ato.run service lockup, using the existing brand symbol. */
export default function AtoLogo({ size = 24, className, wordmark = "ato.run" }: AtoLogoProps) {
  return (
    <span className={className} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
      <picture>
        <source media="(max-width: 640px)" srcSet="/icons/ato-icon-no-border.png" />
        <img
          src="/icons/ato-icon-no-border.svg"
          alt=""
          width={size}
          height={size}
          style={{
            width: `var(--ato-logo-icon-size, ${size}px)`,
            height: `var(--ato-logo-icon-size, ${size}px)`,
            objectFit: "contain",
            display: "block",
            flex: "none",
          }}
        />
      </picture>
      <span
        className="ato-logo-wordmark"
        style={{
          fontFamily: "var(--font-brand)",
          fontSize: `var(--ato-logo-wordmark-size, ${Math.round(size * 0.86)}px)`,
          fontWeight: 600,
          letterSpacing: "-0.02em",
          lineHeight: 1,
          whiteSpace: "nowrap",
        }}
      >{wordmark}</span>
    </span>
  );
}
