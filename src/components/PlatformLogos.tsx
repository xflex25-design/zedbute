import React from "react";

const platforms = [
  "Spotify",
  "Apple Music",
  "Boomplay",
  "Deezer",
  "TikTok",
  "YouTube Music",
  "Instagram",
  "Facebook",
  "WhatsApp",
  "Tidal",
  "Amazon Music",
];

export const PlatformLogos = () => {
  return (
    <section className="py-12 sm:py-16 px-4 bg-white dark:bg-neutral-950 text-black dark:text-white border-y border-neutral-200 dark:border-neutral-800">
      <div className="container mx-auto max-w-5xl text-center">
        <p className="text-xs font-medium uppercase tracking-[0.2em] text-neutral-600 dark:text-neutral-400 mb-8">
          Distribute to 150+ platforms including
        </p>

        {/* Platforms graphic card */}
        <div className="bg-white rounded-md p-6 sm:p-10 border border-neutral-200 dark:border-neutral-800 mb-10 flex flex-col items-center justify-center">
          <div className="w-full max-w-2xl overflow-hidden rounded-md flex items-center justify-center bg-white p-2">
            <img
              src="/assets/aistudio/BmPGx86Vg6CxYSPgQ5p5HGrAlQ_00f93a26.png"
              alt="Global Music Distribution Platforms"
              loading="lazy"
              className="w-full h-auto object-contain max-h-[450px]"
            />
          </div>
        </div>

        {/* Platform name chips */}
        <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-2.5 max-w-4xl mx-auto">
          {platforms.map((name) => (
            <span
              key={name}
              className="px-3.5 py-1.5 rounded-md text-xs sm:text-sm font-medium bg-neutral-100 dark:bg-neutral-900 text-black dark:text-white border border-neutral-200 dark:border-neutral-800 hover:bg-black hover:text-white dark:hover:bg-white dark:hover:text-black transition-colors"
            >
              {name}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
};
