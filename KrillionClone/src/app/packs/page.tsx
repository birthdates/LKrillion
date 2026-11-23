import ComingSoonPage from "@/components/ComingSoonPage";
import { resolveServerI18n } from "@/lib/i18n/server";

export default async function PacksPage() {
  const { t } = await resolveServerI18n();
  return (
    <ComingSoonPage
      title={t("packs.title")}
      subtitle={t("packs.subtitle")}
    />
  );
}
