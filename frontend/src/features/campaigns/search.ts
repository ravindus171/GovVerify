import type { Campaign } from "../../api/campaigns";
import type { Locale } from "../../domain/models";

/** Search visible labels alongside the original report indicators. */
export function matchesCampaignQuery(
  item: Pick<Campaign, "title" | "warning" | "service_id" | "tactics" | "indicators">,
  query: string,
  language: Locale,
  labels: string[],
) {
  const normalise = (value: string) => value.normalize("NFC").toLocaleLowerCase();
  return normalise([
    item.title, item.warning[language], item.warning.en, item.service_id,
    ...item.tactics, ...Object.values(item.indicators).flat(), ...labels,
  ].join(" ")).includes(normalise(query.trim()));
}
