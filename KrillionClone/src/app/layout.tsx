import type { Metadata, Viewport } from "next";
import { LOCALE_META } from "@/lib/i18n/config";
import { I18nProvider } from "@/lib/i18n/I18nProvider";
import { resolveServerI18n } from "@/lib/i18n/server";
import "./globals.css";

const APP_URL = process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://lkrillion.io";
const SITE_TITLE = "LKrillion · the daily dive";
const SITE_DESCRIPTION =
  "Seven prompts a day, same for everyone. Rare answers sink you deeper. Obvious ones barely count.";

export const metadata: Metadata = {
  metadataBase: new URL(APP_URL),
  applicationName: "LKrillion",
  title: {
    default: SITE_TITLE,
    template: "%s · LKrillion",
  },
  description: SITE_DESCRIPTION,
  keywords: [
    "LKrillion",
    "Krillion",
    "daily trivia",
    "word game",
    "obscurity trivia",
    "ocean trivia",
  ],
  openGraph: {
    type: "website",
    siteName: "LKrillion",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    url: "/",
    images: [
      {
        url: "/og-preview.webp",
        width: 2820,
        height: 1466,
        alt: "LKrillion — the daily dive gameplay preview",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    images: ["/og-preview.webp"],
  },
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
