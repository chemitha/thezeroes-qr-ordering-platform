import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { motion } from 'motion/react';
import jsQR from 'jsqr';
import { ArrowLeft, Camera, CheckCircle2, ImagePlus, RefreshCw, Zap, ZapOff } from 'lucide-react';

interface TelegramQrScannerProps {
  onDetected: (path: string) => void;
  onBack: () => void;
}

/**
 * Extracts `/menu/:slug/:tableCode` from a scanned QR payload.
 */
function parseMenuQrPayload(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;

  try {
    const parsed = new URL(text, window.location.origin);
    const match = parsed.pathname.match(/^\/menu\/([^/]+)\/([^/]+)\/?$/);
    if (match) {
      return `/menu/${encodeURIComponent(decodeURIComponent(match[1]))}/${encodeURIComponent(
        decodeURIComponent(match[2]),
      )}`;
    }
  } catch {
    // Fallback below
  }

  const direct = text.match(/^\/?menu\/([^/]+)\/([^/?#]+)\/?$/i);
  if (direct) {
    return `/menu/${encodeURIComponent(direct[1])}/${encodeURIComponent(direct[2])}`;
  }

  return null;
}

/**
 * Telegram-inspired full-screen QR scanner supporting live camera + QR image upload.
 */
export function TelegramQrScanner({ onDetected, onBack }: TelegramQrScannerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const detectedLockRef = useRef(false);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraState, setCameraState] = useState<'starting' | 'active' | 'unavailable'>('starting');
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [scanSuccess, setScanSuccess] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleDecodedText = useCallback(
    (rawText: string, source: 'camera' | 'upload') => {
      if (detectedLockRef.current) return;
      const targetPath = parseMenuQrPayload(rawText);
      if (!targetPath) {
        setErrorMsg(
          source === 'upload'
            ? 'This image does not contain a valid table or room QR code.'
            : 'QR code recognized, but it is not a valid table/room menu link.',
        );
        return;
      }
      detectedLockRef.current = true;
      setErrorMsg(null);
      setScanSuccess(true);
      window.setTimeout(() => {
        onDetected(targetPath);
      }, 420);
    },
    [onDetected],
  );

  // Start / restart camera stream
  useEffect(() => {
    let cancelled = false;
    let rafId = 0;
    let lastScanAt = 0;

    const stopStream = () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };

    const startCamera = async () => {
      stopStream();
      setCameraState('starting');
      setTorchOn(false);
      setTorchSupported(false);

      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraState('unavailable');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1280 },
            height: { ideal: 1280 },
          },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const track = stream.getVideoTracks()[0];
        const caps = track?.getCapabilities?.() as { torch?: boolean } | undefined;
        setTorchSupported(Boolean(caps?.torch));

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setCameraState('active');
        setPermissionDenied(false);

        const tick = (ts: number) => {
          if (cancelled || detectedLockRef.current) return;
          if (ts - lastScanAt >= 140) {
            lastScanAt = ts;
            const video = videoRef.current;
            const canvas = canvasRef.current;
            if (video && canvas && video.readyState >= 2 && video.videoWidth > 0) {
              const size = Math.min(video.videoWidth, video.videoHeight, 720);
              canvas.width = size;
              canvas.height = size;
              const ctx = canvas.getContext('2d', { willReadFrequently: true });
              if (ctx) {
                const sx = (video.videoWidth - size) / 2;
                const sy = (video.videoHeight - size) / 2;
                ctx.drawImage(video, sx, sy, size, size, 0, 0, size, size);
                const imgData = ctx.getImageData(0, 0, size, size);
                const code = jsQR(imgData.data, size, size, {
                  inversionAttempts: 'dontInvert',
                });
                if (code?.data) {
                  handleDecodedText(code.data, 'camera');
                  return;
                }
              }
            }
          }
          rafId = window.requestAnimationFrame(tick);
        };
        rafId = window.requestAnimationFrame(tick);
      } catch (err) {
        if (!cancelled) {
          const name = err instanceof Error ? err.name : '';
          setPermissionDenied(name === 'NotAllowedError' || name === 'PermissionDeniedError');
          setCameraState('unavailable');
        }
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      stopStream();
    };
  }, [facingMode, retryNonce, handleDecodedText]);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    try {
      const next = !torchOn;
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  const handleFileUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);

    const img = new Image();
    const objUrl = URL.createObjectURL(file);
    img.onload = () => {
      try {
        const canvas = canvasRef.current ?? document.createElement('canvas');
        const maxDim = 1200;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          setErrorMsg('Could not read uploaded image.');
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const imgData = ctx.getImageData(0, 0, w, h);
        const code = jsQR(imgData.data, w, h, { inversionAttempts: 'attemptBoth' });
        if (code?.data) {
          handleDecodedText(code.data, 'upload');
        } else {
          setErrorMsg('No QR code detected in that image. Try a clearer photo.');
        }
      } finally {
        URL.revokeObjectURL(objUrl);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objUrl);
      setErrorMsg('Could not load that image file.');
    };
    img.src = objUrl;
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#0A0C10] text-white flex flex-col justify-between overflow-hidden select-none">
      {/* Live Camera Feed */}
      <video
        ref={videoRef}
        playsInline
        muted
        autoPlay
        className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-300 ${
          cameraState === 'active' ? 'opacity-100' : 'opacity-0'
        }`}
      />
      <canvas ref={canvasRef} className="hidden" />

      {/* Top Floating Bar (Telegram Style) */}
      <header className="relative z-20 flex items-center justify-between px-4 pt-4 sm:px-6 sm:pt-5">
        <button
          type="button"
          onClick={onBack}
          className="h-10 px-3.5 rounded-full bg-black/50 hover:bg-black/70 backdrop-blur-md border border-white/15 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ios-press"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back</span>
        </button>

        <div className="h-9 px-4 rounded-full bg-black/50 backdrop-blur-md border border-white/15 inline-flex items-center text-xs font-bold tracking-tight">
          Scan Table QR
        </div>

        <div className="flex items-center gap-2">
          {torchSupported && (
            <button
              type="button"
              onClick={() => void toggleTorch()}
              aria-label={torchOn ? 'Turn off flashlight' : 'Turn on flashlight'}
              className={`w-10 h-10 rounded-full backdrop-blur-md border border-white/15 flex items-center justify-center cursor-pointer ios-press ${
                torchOn ? 'bg-[#FFCC00] text-black' : 'bg-black/50 hover:bg-black/70 text-white'
              }`}
            >
              {torchOn ? <Zap className="w-4 h-4" /> : <ZapOff className="w-4 h-4" />}
            </button>
          )}
          <button
            type="button"
            onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
            aria-label="Switch camera"
            className="w-10 h-10 rounded-full bg-black/50 hover:bg-black/70 backdrop-blur-md border border-white/15 flex items-center justify-center text-white cursor-pointer ios-press"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Center Viewfinder Cutout */}
      <div className="relative z-10 flex-1 flex flex-col items-center justify-center px-6">
        <div
          className="relative w-64 h-64 sm:w-72 sm:h-72 rounded-[30px]"
          style={{
            boxShadow: '0 0 0 9999px rgba(8, 10, 14, 0.62)',
          }}
        >
          {/* Corner Brackets */}
          <span
            className={`absolute -top-0.5 -left-0.5 w-11 h-11 rounded-tl-[28px] border-t-[4px] border-l-[4px] transition-colors ${
              scanSuccess ? 'border-[#34C759]' : 'border-white'
            }`}
          />
          <span
            className={`absolute -top-0.5 -right-0.5 w-11 h-11 rounded-tr-[28px] border-t-[4px] border-r-[4px] transition-colors ${
              scanSuccess ? 'border-[#34C759]' : 'border-white'
            }`}
          />
          <span
            className={`absolute -bottom-0.5 -left-0.5 w-11 h-11 rounded-bl-[28px] border-b-[4px] border-l-[4px] transition-colors ${
              scanSuccess ? 'border-[#34C759]' : 'border-white'
            }`}
          />
          <span
            className={`absolute -bottom-0.5 -right-0.5 w-11 h-11 rounded-br-[28px] border-b-[4px] border-r-[4px] transition-colors ${
              scanSuccess ? 'border-[#34C759]' : 'border-white'
            }`}
          />

          {/* Animated Scan Beam */}
          {!scanSuccess && cameraState === 'active' && (
            <motion.div
              initial={{ y: 20, opacity: 0.35 }}
              animate={{ y: [20, 232, 20], opacity: [0.45, 0.95, 0.45] }}
              transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
              className="mx-5 h-[2.5px] rounded-full bg-gradient-to-r from-transparent via-[#38BDF8] to-transparent shadow-[0_0_12px_#38BDF8]"
            />
          )}

          {/* Success Check Overlay */}
          {scanSuccess && (
            <motion.div
              initial={{ scale: 0.7, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="absolute inset-0 rounded-[28px] bg-[#34C759]/20 backdrop-blur-[2px] flex flex-col items-center justify-center gap-2"
            >
              <CheckCircle2 className="w-12 h-12 text-[#34C759]" />
              <span className="text-xs font-bold text-white">Opening Menu...</span>
            </motion.div>
          )}

          {/* Unavailable / Permission Fallback Message inside Viewfinder */}
          {cameraState === 'unavailable' && !scanSuccess && (
            <div className="absolute inset-0 rounded-[28px] bg-white/6 backdrop-blur-sm flex flex-col items-center justify-center p-5 text-center gap-2.5">
              <Camera className="w-8 h-8 text-white/80" />
              <p className="text-xs font-semibold text-white/95">
                {permissionDenied ? 'Camera access needed' : 'Camera unavailable'}
              </p>
              <p className="text-[11px] text-white/65 leading-relaxed">
                {permissionDenied
                  ? 'Enable camera permission in your browser settings, then tap below.'
                  : 'Allow camera access or upload a QR photo below.'}
              </p>
              <button
                type="button"
                onClick={() => {
                  setErrorMsg(null);
                  setRetryNonce((n) => n + 1);
                }}
                className="mt-1 h-9 px-4 rounded-full bg-[#007AFF] hover:bg-[#0A84FF] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ios-press"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>Allow Camera</span>
              </button>
            </div>
          )}
        </div>

        {/* Instruction / Error Pill */}
        <div className="mt-6 max-w-xs text-center space-y-2">
          <div className="inline-flex items-center px-4 py-2 rounded-full bg-black/55 backdrop-blur-md border border-white/12 text-xs font-medium text-white/90">
            Point camera at your table or room QR code
          </div>
          {errorMsg && (
            <div className="rounded-2xl bg-[#FF3B30]/90 px-4 py-2 text-xs font-semibold text-white shadow-lg">
              {errorMsg}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Action Dock */}
      <footer className="relative z-20 pb-8 pt-3 px-6 flex flex-col items-center gap-3">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleFileUpload}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="h-12 px-6 rounded-full bg-white hover:bg-white/90 text-black text-sm font-bold inline-flex items-center gap-2 shadow-xl cursor-pointer ios-press"
        >
          <ImagePlus className="w-4 h-4 text-[#007AFF]" />
          <span>Upload QR Image</span>
        </button>
      </footer>
    </div>
  );
}
