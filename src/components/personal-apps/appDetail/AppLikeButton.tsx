import { useLocale, getLocale, t } from "@/i18n/locale";
import { Message } from "@/i18n/Message";
import { Heart } from "lucide-react";

export function actionCount(value: number | null | undefined) {
  return typeof value === "number" && Number.isFinite(value)
    ? ` · ${new Intl.NumberFormat(getLocale(), { notation: "compact" }).format(value)}`
    : "";
}

export default function AppLikeButton({
  name,
  count,
  liked,
  disabled,
  onClick,
}: {
  name: string;
  count?: number | null;
  liked: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  useLocale();
  const label = t(liked ? "Unlike {{value0}}" : "Like {{value0}}", { value0: name });
  const countLabel = count == null ? "" : `, ${t("{{value0}} likes", { value0: count })}`;
  return (
    <button
      type="button"
      className="app-details-action app-details-like"
      aria-label={label + countLabel}
      aria-pressed={liked}
      disabled={disabled}
      onClick={onClick}
    >
      <Heart
        size={17}
        aria-hidden="true"
        fill={liked ? "currentColor" : "none"}
      />
      <span><Message message={"Like{{value0}}"} values={{ value0: actionCount(count) }} /></span>
    </button>
  );
}
