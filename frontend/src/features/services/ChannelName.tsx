import { useTranslation } from "react-i18next";
import type { AuthorisedChannel } from "../../domain/models";

export function ChannelName({ channel }: { channel: AuthorisedChannel }) {
  const { t } = useTranslation();
  if (!channel.kind || !channel.purpose) return <>{channel.name}</>;
  return (
    <>
      {t("channel_" + channel.kind, {
        defaultValue: channel.kind.replaceAll("_", " "),
      })}{" "}
      ·{" "}
      {t("purpose_" + channel.purpose, {
        defaultValue: channel.purpose.replaceAll("_", " "),
      })}
      {channel.scope && " · " + channel.scope}
    </>
  );
}
