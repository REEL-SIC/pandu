"use client";

import type { EdgeAiPrediction } from "@/types/pandu";

interface EdgeAiAnalyticsPanelProps {
  prediction: EdgeAiPrediction;
  distanceHistory: number[];
  isOnline: boolean;
}

export default function EdgeAiAnalyticsPanel({
  prediction,
  distanceHistory,
  isOnline,
}: EdgeAiAnalyticsPanelProps) {
  const width = 280;
  const height = 74;
  const padX = 6;
  const padY = 8;

  const points =
    distanceHistory.length >= 2 ? distanceHistory.slice(-20) : [150, 150];
  const maxVal = Math.max(200, ...points);
  const stepX = (width - padX * 2) / Math.max(1, points.length - 1);

  const svgPoints = points
    .map((val, idx) => {
      const x = padX + idx * stepX;
      const clamped = Math.max(0, Math.min(maxVal, val));
      const y = height - padY - (clamped / maxVal) * (height - padY * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  const badgeStyle = !isOnline
    ? "bg-slate-200 text-slate-700 dark:bg-zinc-700 dark:text-zinc-300"
    : prediction.kelas === "TERJATUH" || prediction.kelas === "BAHAYA_DEKAT"
      ? "bg-red-600 text-white"
      : prediction.kelas === "WASPADA_JAUH"
        ? "bg-amber-500 text-white"
        : "bg-emerald-600 text-white";

  return (
    <div className="rounded-2xl bg-white/95 dark:bg-[#141416]/95 backdrop-blur-md border border-slate-200 dark:border-zinc-800 shadow-xl p-4 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <i className="fas fa-microchip text-xs text-[#1b2028] dark:text-[#e7dec8] shrink-0" />
          <span className="text-xs font-extrabold text-[#1b2028] dark:text-white whitespace-nowrap">
            Edge AI (Random Forest)
          </span>
        </div>
        <span
          className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${badgeStyle}`}
        >
          {isOnline ? prediction.kelas : "OFFLINE"}
        </span>
      </div>

      <div className="flex items-baseline justify-between gap-2">
        <p className="text-xs font-bold text-[#1b2028] dark:text-zinc-100">
          {isOnline ? prediction.label : "Menunggu data Edge AI"}
        </p>
        <span className="text-[11px] font-extrabold text-[#5b616e] dark:text-zinc-300 shrink-0">
          {isOnline ? `${prediction.confidence}%` : "--"}
        </span>
      </div>

      {/* SVG Distance History Chart */}
      <div className="rounded-xl bg-[#f3efe4]/70 dark:bg-zinc-900/80 border border-[#e0d9c8] dark:border-zinc-700/60 p-2.5">
        <div className="flex items-center justify-between text-[10px] text-[#5b616e] dark:text-zinc-400 mb-1">
          <span>Riwayat Jarak Sensor (cm)</span>
          <span className="font-bold text-[#1b2028] dark:text-zinc-200">
            {isOnline && prediction.jarakDepanCm !== null
              ? `${prediction.jarakDepanCm} cm`
              : "--"}
          </span>
        </div>
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-14 overflow-visible"
          role="img"
          aria-label="Grafik riwayat jarak sensor Edge AI"
        >
          <polyline
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="text-[#1b2028] dark:text-[#e7dec8]"
            points={
              isOnline
                ? svgPoints
                : `${padX},${height / 2} ${width - padX},${height / 2}`
            }
          />
        </svg>
      </div>
    </div>
  );
}