import type { Metadata } from "next";
import localFont from "next/font/local";
import { MaterialProvider } from "@/src/components/material-provider";
import { ReactGrab } from "@/src/components/react-grab";
import "./global.css";

const helveticaRegular = localFont({
  src: [
    {
      path: "../../public/fonts/Helvetica Regular.otf",
      weight: "400",
      style: "normal",
    },
  ],
  variable: "--font-helvetica",
});

export const metadata: Metadata = {
  title: "Shiorin Graph Tool (CrinGraph)",
  description: "View and compare frequency response graphs for earphones/headphones.",
  appleWebApp: { capable: true, title: "Shiorin Graph Tool (CrinGraph)", statusBarStyle: "black-translucent" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={helveticaRegular.variable}
    >
      <head>
        {process.env.NODE_ENV === "development" && <ReactGrab />}
      </head>
      <body><MaterialProvider>{children}</MaterialProvider></body>
    </html>
  );
}
