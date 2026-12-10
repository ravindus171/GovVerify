import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../api";
import { useResource } from "../../components/common";
import { locale } from "../../i18n";

export function useServiceLabels() {
  const { t } = useTranslation();
  const language = locale();
  const { data } = useResource(
    useCallback((signal) => api.services(language, signal), [language]),
  );
  return (id: string) =>
    data?.find((service) => service.id === id)?.title ?? t("unknown");
}
