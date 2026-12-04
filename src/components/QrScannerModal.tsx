"use client";

import { useEffect, useRef, useState } from "react";

interface QrScannerModalProps {
  open: boolean;
  onClose: () => void;
  onDetected: (stickId: string) => void;
}

interface BarcodeDetectorResult {
  rawValue?: string;
}

interface BarcodeDetectorInstance {
  detect: (
    source: HTMLVideoElement | ImageBitmap
  ) => Promise<BarcodeDetectorResult[]>;
}

interface BarcodeDetectorConstructor {
  new (options?: { formats?: string[] }): BarcodeDetectorInstance;
}

function parseStickCodeFromQr(raw: string): string {
  const cleaned = raw.trim();
  if (!cleaned) return "";
  try {
    const parsed = JSON.parse(cleaned) as {
      id?: string;
      kode?: string;
      stickCode?: string;
      id_tongkat?: string;
    };
    const found =
      parsed.id_tongkat || parsed.stickCode || parsed.kode || parsed.id;
    if (found) return String(found).trim().toUpperCase();
  } catch {
    // not JSON, check URL params or plain code
  }
  try {
    const url = new URL(cleaned);
    const param =
      url.searchParams.get("id") ||
      url.searchParams.get("kode") ||
      url.searchParams.get("tongkat");
    if (param) return param.trim().toUpperCase();
  } catch {
    // plain text
  }
  return cleaned.toUpperCase();
}

export default function QrScannerModal({
  open,
  onClose,
  onDetected,
}: QrScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  const [cameraError, setCameraError] = useState("");
  const [detectorSupported, setDetectorSupported] = useState(true);
  const [manualCode, setManualCode] = useState("");

  useEffect(() => {
    if (!open) return;

    let stopped = false;
    setCameraError("");
    setManualCode("");

    async function startCamera() {
      if (
        typeof navigator === "undefined" ||
        !navigator.mediaDevices?.getUserMedia
      ) {
        setCameraError(
          "Kamera tidak tersedia di browser ini. Masukkan ID tongkat secara manual di bawah."
        );
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        if (stopped) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }

        const win = window as unknown as {
          BarcodeDetector?: BarcodeDetectorConstructor;
        };

        if (!win.BarcodeDetector) {
          setDetectorSupported(false);
          return;
        }

        const detector = new win.BarcodeDetector({
          formats: ["qr_code", "code_128", "code_39", "ean_13", "ean_8"],
        });

        const scanLoop = async () => {
          if (stopped) return;
          const video = videoRef.current;
          if (video && video.readyState >= 2) {
            try {
              const codes = await detector.detect(video);
              if (codes.length > 0 && codes[0].rawValue) {
                const parsed = parseStickCodeFromQr(codes[0].rawValue);
                if (parsed) {
                  onDetected(parsed);
                  onClose();
                  return;
                }
              }
            } catch {
              // keep scanning
            }
          }
          rafRef.current = requestAnimationFrame(scanLoop);
        };

        rafRef.current = requestAnimationFrame(scanLoop);
      } catch {
        setCameraError(
          "Izin kamera ditolak atau kamera tidak ditemukan. Anda tetap bisa memasukkan ID tongkat di bawah."
        );
      }
    }

    startCamera();

    return () => {
      stopped = true;
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [open, onClose, onDetected]);

  if (!open) return null;

  function handleConfirmManual(e: React.FormEvent) {
    e.preventDefault();
    const code = parseStickCodeFromQr(manualCode);
    if (!code) return;
    onDetected(code);
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-white dark:bg-[#1d232c] border border-[#e8e2d2] dark:border-[#2a323e] rounded-2xl p-5 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-extrabold text-[#1b2028] dark:text-white">
              Pindai kode QR tongkat
            </h3>
            <p className="text-xs text-[#5b616e] dark:text-slate-400 mt-0.5">
              Arahkan kamera ke label QR pada tongkat untuk menyambungkan.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pemindai QR"
            className="w-8 h-8 rounded-lg bg-[#f3efe4] dark:bg-[#2b3340] text-[#1b2028] dark:text-white flex items-center justify-center cursor-pointer"
          >
            <i className="fas fa-xmark text-sm" />
          </button>
        </div>

        <div className="relative rounded-xl overflow-hidden bg-[#1b2028] aspect-square max-h-[260px] w-full flex items-center justify-center">
          {cameraError ? (
            <div className="p-5 text-center text-xs text-slate-300 leading-relaxed">
              <i className="fas fa-camera-slash text-2xl text-[#e7dec8] mb-2 block" />
              {cameraError}
            </div>
          ) : (
            <>
              <video
                ref={videoRef}
                playsInline
                muted
                className="w-full h-full object-cover"
              />
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="w-44 h-44 rounded-2xl border-2 border-[#e7dec8] shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]" />
              </div>
            </>
          )}
        </div>

        {!detectorSupported && !cameraError && (
          <p className="text-[11px] text-[#5b616e] dark:text-slate-400">
            Browser ini tidak mendukung deteksi QR otomatis. Ketik ID yang
            tertera pada label QR tongkat di bawah.
          </p>
        )}

        <form onSubmit={handleConfirmManual} className="flex gap-2">
          <input
            type="text"
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
            placeholder="Atau ketik ID tongkat (mis. TJ-024)"
            className="flex-1 h-10 px-3.5 rounded-xl border border-slate-200 dark:border-[#343e4d] bg-white dark:bg-[#252c37] text-xs text-[#1b2028] dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#1b2028] dark:focus:border-[#e7dec8]"
          />
          <button
            type="submit"
            className="px-4 h-10 rounded-xl bg-[#1b2028] dark:bg-[#e7dec8] text-white dark:text-[#1b2028] text-xs font-bold cursor-pointer"
          >
            Pakai ID
          </button>
        </form>
      </div>
    </div>
  );
}
