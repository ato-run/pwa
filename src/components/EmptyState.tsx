import { t, useLocale } from "@/i18n/locale";
interface EmptyStateProps {
  message: string;
}

export default function EmptyState({ message }: EmptyStateProps) {
  useLocale();
  return <div className="empty-state">{t(message)}</div>;
}
