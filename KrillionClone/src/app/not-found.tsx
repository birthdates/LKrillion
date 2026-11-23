import Link from "next/link";
import { createTranslator } from "@/lib/i18n";
import { resolveServerI18n } from "@/lib/i18n/server";

export default async function NotFound() {
  const { messages } = await resolveServerI18n();
  const t = createTranslator(messages);

  return (
    <div className="min-h-screen bg-abyss flex flex-col items-center justify-center text-foam p-4 text-center">
      <h2 className="text-4xl text-lumen-pink mb-4">{t("notFound.title")}</h2>
      <p className="text-lg text-drift mb-6">{t("notFound.subtitle")}</p>
      <Link
        href="/"
        className="px-6 py-3 bg-surface border-2 border-lumen-cyan text-lumen-cyan hover:bg-shallow transition-colors"
      >
        {t("common.returnToSurface")}
      </Link>
    </div>
  );
}
