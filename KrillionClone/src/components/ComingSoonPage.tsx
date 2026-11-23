import Link from "next/link";
import { resolveServerI18n } from "@/lib/i18n/server";

export default async function ComingSoonPage({
  title,
  subtitle,
}: {
  title: string;
  subtitle: string;
}) {
  const { messages } = await resolveServerI18n();
  return (
    <main className="flex-1 flex flex-col items-center justify-center min-h-screen bg-abyss px-4 text-center relative">
      <div className="crt-scanlines fixed inset-0 z-40" />
      <div className="bg-surface border border-line-muted p-8 max-w-md w-full z-10">
        <p className="text-sm tracking-[0.25em] text-lumen-cyan mb-2">
          {messages.common.appName}
        </p>
        <h1 className="text-4xl text-foam tracking-wider mb-3">{title}</h1>
        <p className="text-lg text-drift mb-6">{subtitle}</p>
        <Link
          href="/"
          className="inline-block px-6 py-2.5 bg-shallow border border-lumen-cyan text-lg tracking-[0.2em] text-foam hover:bg-line"
        >
          {messages.common.backToDailyDive}
        </Link>
      </div>
    </main>
  );
}
