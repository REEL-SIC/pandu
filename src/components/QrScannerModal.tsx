"use client";

import { useEffect, useRef, useState } from "react";

interface QrScannerModalProps {
  open: boolean;
  onClose: () => void;
  onDetected: (stickId: string) => void;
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
    // not JSON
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
  const [scanMode, setScanMode] = useState<"camera" | "gallery">("camera");
  const [cameraError, setCameraError] = useState("");
  const [cameraStarting, setCameraStarting] = useState(false);
  const [galleryError, setGalleryError] = useState("");
  const [galleryScanning, setGalleryScanning] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scannerRef = useRef<{
    stop: () => Promise<void>;
    clear: () => void;
  } | null>(null);
  const hasDetectedRef = useRef(false);

  // Cleanly stop active camera scanner
  async function stopActiveScanner() {
    const instance = scannerRef.current;
    scannerRef.current = null;
    if (!instance) return;
    try {
      await instance.stop();
    } catch {
      // ignore if already stopped
    }
    try {
      instance.clear();
    } catch {
      // ignore
    }
  }

  // Start live camera scanner when modal is open in "camera" mode
  useEffect(() => {
    if (!open || scanMode !== "camera") {
      stopActiveScanner();
      return;
    }

    let cancelled = false;
    hasDetectedRef.current = false;
    setCameraError("");
    setCameraStarting(true);

    async function initCamera() {
      try {
        const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import(
          "html5-qrcode"
        );
        if (cancelled) return;

        const formatsToSupport = [
          Html5QrcodeSupportedFormats.QR_CODE,
          Html5QrcodeSupportedFormats.CODE_128,
          Html5QrcodeSupportedFormats.CODE_39,
          Html5QrcodeSupportedFormats.EAN_13,
          Html5QrcodeSupportedFormats.EAN_8,
          Html5QrcodeSupportedFormats.UPC_A,
          Html5QrcodeSupportedFormats.UPC_E,
        ];

        const html5Qr = new Html5Qrcode("tj-qr-camera-region", {
          formatsToSupport,
          verbose: false,
        });
        scannerRef.current = html5Qr;

        const onSuccess = (decodedText: string) => {
          if (hasDetectedRef.current || cancelled) return;
          const parsed = parseStickCodeFromQr(decodedText);
          if (!parsed) return;
          hasDetectedRef.current = true;
          stopActiveScanner().finally(() => {
            onDetected(parsed);
            onClose();
          });
        };

        const config = {
          fps: 10,
          qrbox: { width: 220, height: 220 },
          aspectRatio: 1,
        };

        try {
          await html5Qr.start(
            { facingMode: "environment" },
            config,
            onSuccess,
            () => {
              // ignore per-frame no-code errors
            }
          );
        } catch {
          // Fallback to first available camera (e.g. laptop webcam)
          const cameras = await Html5Qrcode.getCameras();
          if (cancelled) return;
          if (!cameras || cameras.length === 0) {
            throw new Error("Kamera tidak ditemukan pada perangkat ini.");
          }
          await html5Qr.start(cameras[0].id, config, onSuccess, () => {
            // ignore
          });
        }

        if (!cancelled) {
          setCameraStarting(false);
        }
      } catch (err) {
        if (!cancelled) {
          setCameraStarting(false);
          const msg =
            err instanceof Error && err.message
              ? err.message
              : "Gagal membuka kamera. Pastikan izin kamera diaktifkan atau gunakan tab Upload Foto.";
          setCameraError(
            msg.includes("NotAllowedError") || msg.includes("Permission")
              ? "Izin kamera ditolak. Aktifkan izin kamera di browser atau pilih 'Upload Foto' dari galeri."
              : "Kamera tidak dapat diakses. Gunakan opsi 'Upload Foto' dari galeri atau ketik ID langsung."
          );
        }
      }
    }

    // Small delay to ensure #tj-qr-camera-region is mounted in DOM
    const t = setTimeout(initCamera, 80);

    return () => {
      cancelled = true;
      clearTimeout(t);
      stopActiveScanner();
    };
  }, [open, scanMode, onClose, onDetected]);

  // Reset state when modal opens
  useEffect(() => {
    if (open) {
      setScanMode("camera");
      setCameraError("");
      setGalleryError("");
      setGalleryScanning(false);
    }
  }, [open]);

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setGalleryError("");
    setGalleryScanning(true);

    try {
      const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import(
        "html5-qrcode"
      );
      const formatsToSupport = [
        Html5QrcodeSupportedFormats.QR_CODE,
        Html5QrcodeSupportedFormats.CODE_128,
        Html5QrcodeSupportedFormats.CODE_39,
        Html5QrcodeSupportedFormats.EAN_13,
        Html5QrcodeSupportedFormats.EAN_8,
        Html5QrcodeSupportedFormats.UPC_A,
        Html5QrcodeSupportedFormats.UPC_E,
      ];

      const fileScanner = new Html5Qrcode("tj-qr-file-region", {
        formatsToSupport,
        verbose: false,
      });

      const decodedText = await fileScanner.scanFile(file, false);
      try {
        fileScanner.clear();
      } catch {
        // ignore
      }

      const parsed = parseStickCodeFromQr(decodedText);
      if (!parsed) {
        setGalleryError("Kode tidak terbaca dari foto ini. Coba foto yang lebih jelas.");
        return;
      }

      onDetected(parsed);
      onClose();
    } catch {
      setGalleryError(
        "QR code / barcode tidak terdeteksi di foto ini. Pastikan foto jelas, tidak buram, dan barcode terlihat utuh."
      );
    } finally {
      setGalleryScanning(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-white dark:bg-[#1d232c] border border-[#e8e2d2] dark:border-[#2a323e] rounded-2xl p-5 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-extrabold text-[#1b2028] dark:text-white">
              Pindai QR / Barcode Tongkat
            </h3>
            <p className="text-xs text-[#5b616e] dark:text-slate-400 mt-0.5">
              Pindai langsung lewat kamera atau upload foto dari galeri.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pemindai"
            className="w-8 h-8 rounded-lg bg-[#f3efe4] dark:bg-[#2b3340] text-[#1b2028] dark:text-white flex items-center justify-center cursor-pointer"
          >
            <i className="fas fa-xmark text-sm" />
          </button>
        </div>

        {/* Mode Switcher: Kamera Langsung vs Upload Foto */}
        <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#f3efe4] dark:bg-[#252c37]">
          <button
            type="button"
            onClick={() => {
              setScanMode("camera");
              setGalleryError("");
            }}
            className={`h-9 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              scanMode === "camera"
                ? "bg-[#1b2028] text-white dark:bg-[#e7dec8] dark:text-[#1b2028]"
                : "text-[#5b616e] dark:text-slate-300"
            }`}
          >
            <i className="fas fa-camera text-xs" />
            <span>Kamera langsung</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setScanMode("gallery");
              setCameraError("");
            }}
            className={`h-9 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              scanMode === "gallery"
                ? "bg-[#1b2028] text-white dark:bg-[#e7dec8] dark:text-[#1b2028]"
                : "text-[#5b616e] dark:text-slate-300"
            }`}
          >
            <i className="fas fa-image text-xs" />
            <span>Upload foto</span>
          </button>
        </div>

        {/* Camera View */}
        {scanMode === "camera" && (
          <div className="space-y-3">
            <div className="relative rounded-xl overflow-hidden bg-[#1b2028] min-h-[260px] w-full flex items-center justify-center">
              <div id="tj-qr-camera-region" className="w-full" />

              {cameraStarting && !cameraError && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#1b2028] text-slate-200 text-xs gap-2">
                  <i className="fas fa-spinner fa-spin text-lg text-[#e7dec8]" />
                  <span>Membuka kamera...</span>
                </div>
              )}

              {cameraError && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#1b2028] p-5 text-center text-xs text-slate-300 leading-relaxed gap-3">
                  <i className="fas fa-camera-slash text-2xl text-[#e7dec8]" />
                  <p>{cameraError}</p>
                  <button
                    type="button"
                    onClick={() => setScanMode("gallery")}
                    className="px-4 h-9 rounded-lg bg-[#e7dec8] text-[#1b2028] font-bold text-xs cursor-pointer"
                  >
                    Upload foto dari galeri
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Gallery Upload View */}
        {scanMode === "gallery" && (
          <div className="space-y-3">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileUpload}
              className="hidden"
            />
            <button
              type="button"
              disabled={galleryScanning}
              onClick={() => fileInputRef.current?.click()}
              className="w-full min-h-[200px] rounded-xl border-2 border-dashed border-[#dcd1b6] dark:border-[#343e4d] bg-[#f3efe4]/60 dark:bg-[#252c37] hover:bg-[#f3efe4] dark:hover:bg-[#2b3340] p-6 flex flex-col items-center justify-center gap-2.5 text-center transition-colors cursor-pointer"
            >
              <div className="w-12 h-12 rounded-xl bg-[#1b2028] dark:bg-[#e7dec8] text-white dark:text-[#1b2028] flex items-center justify-center">
                <i
                  className={`fas ${galleryScanning ? "fa-spinner fa-spin" : "fa-cloud-arrow-up"} text-lg`}
                />
              </div>
              <p className="text-sm font-bold text-[#1b2028] dark:text-white">
                {galleryScanning
                  ? "Memindai foto barcode..."
                  : "Pilih foto QR / barcode dari galeri"}
              </p>
              <p className="text-xs text-[#5b616e] dark:text-slate-400">
                Mendukung format JPG, PNG, WebP (QR Code &amp; Barcode)
              </p>
            </button>

            {galleryError && (
              <div className="p-3 rounded-xl bg-[#f3efe4] dark:bg-[#252c37] border border-[#dcd1b6] dark:border-[#343e4d] text-xs font-medium text-[#991b1b] dark:text-red-300">
                {galleryError}
              </div>
            )}
          </div>
        )}

        {/* Hidden DOM element required by html5-qrcode for file scanning */}
        <div id="tj-qr-file-region" className="hidden" />
      </div>
    </div>
  );
}
