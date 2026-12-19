import React, { useEffect, useMemo, useState } from 'react';
import {
  Download,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Maximize2,
  Grid3x3,
  FileText,
  Image as ImageIcon,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import { OpenFile } from '../types/remote';
import { DownloadRemotePath } from '../../wailsjs/go/main/App';
import { Button } from './ui/button';
import { toast } from 'sonner';

interface FilePreviewProps {
  file: OpenFile;
  /** Optional raw SVG text when previewing an editable .svg file */
  svgText?: string;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export const FilePreview: React.FC<FilePreviewProps> = ({ file, svgText }) => {
  const [zoom, setZoom] = useState<number>(1);
  const [fitMode, setFitMode] = useState<boolean>(true);
  const [showCheckerboard, setShowCheckerboard] = useState<boolean>(true);
  const [dimensions, setDimensions] = useState<{ w: number; h: number } | null>(null);
  const [downloading, setDownloading] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const isSvg = svgText !== undefined || file.mimeType === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg');
  const effectiveMime = isSvg ? 'image/svg+xml' : file.mimeType || 'application/octet-stream';
  const isImage = effectiveMime.startsWith('image/');
  const isPdf = effectiveMime === 'application/pdf';

  // Reset zoom/error state when switching files
  useEffect(() => {
    setZoom(1);
    setFitMode(true);
    setDimensions(null);
    setLoadError(null);
  }, [file.path]);

  // Build Blob URL cleanly and revoke on change/unmount
  const blobUrl = useMemo(() => {
    try {
      if (isSvg && svgText !== undefined) {
        const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
        return URL.createObjectURL(blob);
      }
      if ((isImage || isPdf) && file.base64Content) {
        const blob = base64ToBlob(file.base64Content, effectiveMime);
        return URL.createObjectURL(blob);
      }
    } catch (err) {
      console.error('Failed to decode preview data:', err);
    }
    return null;
  }, [isSvg, svgText, isImage, isPdf, file.base64Content, effectiveMime]);

  useEffect(() => {
    return () => {
      if (blobUrl) {
        URL.revokeObjectURL(blobUrl);
      }
    };
  }, [blobUrl]);

  const handleDownload = async () => {
    setDownloading(true);
    try {
      const savedPath = await DownloadRemotePath(file.sessionId, file.path, false);
      if (savedPath) {
        toast.success(`Downloaded ${file.name}`);
      }
    } catch (err: any) {
      toast.error(`Download failed: ${err?.message || err}`);
    } finally {
      setDownloading(false);
    }
  };

  // Fallback for non-previewable binary files
  if (!isImage && !isPdf) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center bg-zinc-50 dark:bg-zinc-950 text-zinc-600 dark:text-zinc-400 select-none p-6">
        <AlertCircle className="w-11 h-11 text-amber-500 mb-3" />
        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Binary File Detected</h3>
        <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 text-center max-w-md">
          <span className="font-mono text-zinc-700 dark:text-zinc-300">{file.name}</span> cannot be previewed directly in the editor.
        </p>
        <p className="text-[11px] font-mono text-zinc-400 dark:text-zinc-500 mt-2 tabular-nums">
          {formatFileSize(file.size)}
        </p>
        <Button
          size="sm"
          variant="outline"
          disabled={downloading}
          onClick={handleDownload}
          className="mt-4 h-8 text-xs px-3 cursor-pointer"
        >
          {downloading ? (
            <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
          ) : (
            <Download className="w-3.5 h-3.5 mr-1.5" />
          )}
          Download File
        </Button>
      </div>
    );
  }

  // Image / SVG Viewer
  if (isImage) {
    return (
      <div className="flex-1 flex flex-col h-full min-h-0 bg-zinc-50 dark:bg-zinc-950 overflow-hidden">
        {/* Top Toolbar */}
        <div className="h-9 px-3 border-b border-zinc-200 dark:border-zinc-800/80 bg-zinc-100/70 dark:bg-zinc-900/60 flex items-center justify-between gap-2 text-xs shrink-0 select-none">
          <div className="flex items-center gap-2 min-w-0">
            <ImageIcon className="w-3.5 h-3.5 text-blue-500 shrink-0" />
            <span className="font-medium text-zinc-800 dark:text-zinc-200 truncate">{file.name}</span>
            {dimensions && (
              <span className="text-[10.5px] font-mono text-zinc-500 dark:text-zinc-400 tabular-nums shrink-0">
                {dimensions.w} × {dimensions.h}
              </span>
            )}
            <span className="text-[10.5px] font-mono text-zinc-400 dark:text-zinc-500 tabular-nums shrink-0">
              {formatFileSize(file.size)}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                setFitMode(false);
                setZoom((z) => Math.max(0.1, Math.round((z - 0.25) * 100) / 100));
              }}
              className="p-1 rounded hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
              title="Zoom out"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setFitMode(false);
                setZoom(1);
              }}
              className="px-1.5 py-0.5 rounded hover:bg-zinc-200 dark:hover:bg-zinc-800 font-mono text-[10.5px] text-zinc-700 dark:text-zinc-300 tabular-nums cursor-pointer min-w-[44px] text-center"
              title="Reset zoom to 100%"
            >
              {fitMode ? 'Fit' : `${Math.round(zoom * 100)}%`}
            </button>
            <button
              type="button"
              onClick={() => {
                setFitMode(false);
                setZoom((z) => Math.min(8, Math.round((z + 0.25) * 100) / 100));
              }}
              className="p-1 rounded hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
              title="Zoom in"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setFitMode(true);
                setZoom(1);
              }}
              className={`p-1 rounded cursor-pointer transition-colors ${
                fitMode
                  ? 'bg-zinc-200 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100'
                  : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
              title="Fit to viewport"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setFitMode(false);
                setZoom(1);
              }}
              className="p-1 rounded hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
              title="Actual size (100%)"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <span className="w-px h-4 bg-zinc-300 dark:bg-zinc-700 mx-0.5" />
            <button
              type="button"
              onClick={() => setShowCheckerboard((v) => !v)}
              className={`p-1 rounded cursor-pointer transition-colors ${
                showCheckerboard
                  ? 'bg-zinc-200 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100'
                  : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
              title="Toggle transparency grid"
            >
              <Grid3x3 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={downloading}
              onClick={handleDownload}
              className="inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 text-[11px] font-medium cursor-pointer disabled:opacity-40"
              title="Download file"
            >
              {downloading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">Download</span>
            </button>
          </div>
        </div>

        {/* Scrollable Image Canvas */}
        <div
          className="flex-1 min-h-0 overflow-auto flex items-center justify-center p-6"
          style={
            showCheckerboard
              ? {
                  backgroundImage:
                    'linear-gradient(45deg, rgba(128,128,128,0.14) 25%, transparent 25%), linear-gradient(-45deg, rgba(128,128,128,0.14) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(128,128,128,0.14) 75%), linear-gradient(-45deg, transparent 75%, rgba(128,128,128,0.14) 75%)',
                  backgroundSize: '16px 16px',
                  backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
                }
              : undefined
          }
        >
          {loadError || !blobUrl ? (
            <div className="text-center text-xs text-zinc-500 space-y-2">
              <AlertCircle className="w-8 h-8 text-amber-500 mx-auto" />
              <p>{loadError || 'Unable to render image preview.'}</p>
              <Button size="sm" variant="outline" onClick={handleDownload} className="h-7 text-xs cursor-pointer">
                <Download className="w-3 h-3 mr-1" />
                Download Instead
              </Button>
            </div>
          ) : (
            <img
              src={blobUrl}
              alt={file.name}
              onLoad={(e) => {
                const img = e.currentTarget;
                if (img.naturalWidth && img.naturalHeight) {
                  setDimensions({ w: img.naturalWidth, h: img.naturalHeight });
                }
              }}
              onError={() => setLoadError(`Failed to decode ${file.name}`)}
              style={
                fitMode
                  ? { maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }
                  : {
                      width: dimensions ? `${dimensions.w * zoom}px` : undefined,
                      maxWidth: 'none',
                      maxHeight: 'none',
                    }
              }
              className="rounded shadow-md select-none"
            />
          )}
        </div>
      </div>
    );
  }

  // PDF Viewer
  return (
    <div className="flex-1 flex flex-col h-full min-h-0 bg-zinc-50 dark:bg-zinc-950 overflow-hidden">
      <div className="h-9 px-3 border-b border-zinc-200 dark:border-zinc-800/80 bg-zinc-100/70 dark:bg-zinc-900/60 flex items-center justify-between gap-2 text-xs shrink-0 select-none">
        <div className="flex items-center gap-2 min-w-0">
          <FileText className="w-3.5 h-3.5 text-rose-500 shrink-0" />
          <span className="font-medium text-zinc-800 dark:text-zinc-200 truncate">{file.name}</span>
          <span className="text-[10.5px] font-mono text-zinc-400 dark:text-zinc-500 tabular-nums shrink-0">
            {formatFileSize(file.size)}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[10.5px] text-zinc-400 hidden md:inline">
            If blank on Linux, download to open locally
          </span>
          <button
            type="button"
            disabled={downloading}
            onClick={handleDownload}
            className="inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 text-[11px] font-medium cursor-pointer disabled:opacity-40"
            title="Download PDF"
          >
            {downloading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
            <span>Download</span>
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 bg-zinc-200/70 dark:bg-zinc-900">
        {blobUrl ? (
          <iframe src={blobUrl} title={file.name} className="w-full h-full border-0 bg-white" />
        ) : (
          <div className="h-full flex flex-col items-center justify-center text-xs text-zinc-500 gap-2 p-6">
            <AlertCircle className="w-8 h-8 text-amber-500" />
            <p>Unable to decode PDF preview.</p>
            <Button size="sm" variant="outline" onClick={handleDownload} className="h-7 text-xs cursor-pointer">
              <Download className="w-3 h-3 mr-1" />
              Download PDF
            </Button>
          </div>
        )}
      </div>
    </div>
  );
};
