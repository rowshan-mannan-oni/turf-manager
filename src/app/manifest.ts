import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Turf Manager",
    short_name: "Turf",
    description: "Football with your friends: matches, teams, tournaments and turf bookings.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    background_color: "#07150f",
    theme_color: "#07150f",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
