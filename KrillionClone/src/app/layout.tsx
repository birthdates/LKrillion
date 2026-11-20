import type { Metadata, Viewport } from "next";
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

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased">
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `try{if(localStorage.getItem("krillion-contrast")==="1")document.documentElement.classList.add("colorblind")}catch(e){}`,
          }}
        />
      </head>
      <body className="min-h-full flex flex-col relative overflow-x-hidden">
        {children}
      </body>
    </html>
  );
}
