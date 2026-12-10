import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Pandu — Pendamping Perjalanan",
    short_name: "Pandu",
    description:
      "Dashboard IoT Real-Time Smart Blind Stick (Tongkat Bantu Jalan Tunanetra) dan Asisten Suara Pandu AI.",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#1b2028",
    icons: [
      {
        src: "/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
