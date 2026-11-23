import type { Metadata, Viewport } from "next";
import { LOCALE_META } from "@/lib/i18n/config";
import { I18nProvider } from "@/lib/i18n/I18nProvider";
import { resolveServerI18n } from "@/lib/i18n/server";
import "./globals.css";

export const metadata: Metadata = {
  title: "LKrillion · the daily dive",
  description:
    "Seven prompts a day, same for everyone. Rare answers sink you deeper. Obvious ones barely count.",
  icons: {
    icon: "/icon.png",
    apple: "/apple-icon.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#050a14",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const { locale, preference, messages } = await resolveServerI18n();
  const dir = LOCALE_META[locale].dir;

  return (
    <html lang={locale} dir={dir} className="h-full antialiased">
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `try{if(localStorage.getItem("krillion-contrast")==="1")document.documentElement.classList.add("colorblind")}catch(e){}`,
          }}
        />
      </head>
      <body className="min-h-full flex flex-col relative overflow-x-hidden">
        <I18nProvider
          initialLocale={locale}
          initialPreference={preference}
          initialMessages={messages}
        >
          {children}
        </I18nProvider>
      </body>
    </html>
  );
}
