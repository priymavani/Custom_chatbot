"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, ExternalLink, ImageOff, X } from "lucide-react";
import { sanitizeExternalUrl } from "@/components/renderers/Citation";
import { Button } from "@/components/ui/button";

function normalizeImageItem(img, idx) {
  if (!img || typeof img !== "object") return null;
  const thumbnailUrl = sanitizeExternalUrl(img.thumbnailUrl || img.imageUrl);
  const imageUrl = sanitizeExternalUrl(img.imageUrl || img.thumbnailUrl);
  const sourceUrl = sanitizeExternalUrl(img.sourceUrl);
  if (!thumbnailUrl && !imageUrl) return null;

  return {
    id: img.id || `img_${idx + 1}`,
    title: String(img.title || img.sourceName || "Image").trim(),
    thumbnailUrl: thumbnailUrl || imageUrl,
    imageUrl: imageUrl || thumbnailUrl,
    sourceUrl,
    sourceName: img.sourceName ? String(img.sourceName).trim() : "",
    width: img.width || null,
    height: img.height || null,
  };
}

export function ImageGallery({ images = [] }) {
  const safeImages = Array.isArray(images)
    ? images.map(normalizeImageItem).filter(Boolean)
    : [];

  const [loadedIds, setLoadedIds] = useState({});
  const [failedIds, setFailedIds] = useState({});
  const [lightboxIndex, setLightboxIndex] = useState(null);

  useEffect(() => {
    if (lightboxIndex === null) return undefined;

    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        setLightboxIndex(null);
      } else if (e.key === "ArrowRight") {
        setLightboxIndex((prev) =>
          prev === null ? null : (prev + 1) % safeImages.length
        );
      } else if (e.key === "ArrowLeft") {
        setLightboxIndex((prev) =>
          prev === null ? null : (prev - 1 + safeImages.length) % safeImages.length
        );
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightboxIndex, safeImages.length]);

  if (safeImages.length === 0) {
    return null;
  }

  const activeImage =
    lightboxIndex !== null && safeImages[lightboxIndex] ? safeImages[lightboxIndex] : null;

  return (
    <div className="my-2" aria-label="Search images">
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        {safeImages.map((image, idx) => {
          const isLoaded = Boolean(loadedIds[image.id]);
          const isFailed = Boolean(failedIds[image.id]);

          return (
            <div
              key={image.id}
              className="group relative overflow-hidden rounded-lg border border-border bg-muted/30"
            >
              {isFailed ? (
                <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-1.5 p-3 text-center text-xs text-muted-foreground">
                  <ImageOff className="h-5 w-5" aria-hidden="true" />
                  <span>Image unavailable</span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setLightboxIndex(idx)}
                  className="relative block aspect-[4/3] w-full overflow-hidden bg-muted/40 text-left focus:outline-none focus:ring-2 focus:ring-ring/50"
                  aria-label={`Preview image: ${image.title}`}
                >
                  {!isLoaded && (
                    <div
                      className="absolute inset-0 animate-pulse bg-muted"
                      aria-hidden="true"
                    />
                  )}
                  {/* Dynamic external Google Images domains require native <img> rather than static next/image allowlists */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={image.thumbnailUrl}
                    alt={image.title}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onLoad={() =>
                      setLoadedIds((prev) => ({ ...prev, [image.id]: true }))
                    }
                    onError={() =>
                      setFailedIds((prev) => ({ ...prev, [image.id]: true }))
                    }
                    className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                  />
                </button>
              )}

              <div className="flex items-center justify-between gap-2 border-t border-border/60 bg-background/90 px-2.5 py-1.5">
                <span className="truncate text-[11px] font-medium text-foreground" title={image.title}>
                  {image.sourceName || image.title}
                </span>
                {image.sourceUrl && (
                  <a
                    href={image.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    aria-label={`Open source for ${image.title}`}
                    title="Open original source"
                    className="shrink-0 text-muted-foreground transition-colors hover:text-foreground"
                  >
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {activeImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={activeImage.title}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setLightboxIndex(null)}
        >
          <div
            className="relative flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-border bg-background shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-foreground">
                  {activeImage.title}
                </p>
                {activeImage.sourceName && (
                  <p className="truncate text-xs text-muted-foreground">
                    Source: {activeImage.sourceName}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                {activeImage.sourceUrl && (
                  <a
                    href={activeImage.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-2.5 text-xs font-medium text-foreground hover:bg-muted"
                  >
                    <span>Visit source</span>
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                )}
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  onClick={() => setLightboxIndex(null)}
                  aria-label="Close image preview"
                  className="h-8 w-8"
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            </div>

            <div className="relative flex flex-1 items-center justify-center overflow-auto bg-muted/30 p-4">
              {safeImages.length > 1 && (
                <Button
                  type="button"
                  size="icon"
                  variant="secondary"
                  aria-label="Previous image"
                  onClick={() =>
                    setLightboxIndex(
                      (lightboxIndex - 1 + safeImages.length) % safeImages.length
                    )
                  }
                  className="absolute left-3 top-1/2 -translate-y-1/2 h-8 w-8 rounded-full"
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
              )}

              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={activeImage.imageUrl}
                alt={activeImage.title}
                referrerPolicy="no-referrer"
                onError={(e) => {
                  if (
                    activeImage.thumbnailUrl &&
                    e.currentTarget.src !== activeImage.thumbnailUrl
                  ) {
                    e.currentTarget.src = activeImage.thumbnailUrl;
                  }
                }}
                className="max-h-[70vh] max-w-full rounded object-contain"
              />

              {safeImages.length > 1 && (
                <Button
                  type="button"
                  size="icon"
                  variant="secondary"
                  aria-label="Next image"
                  onClick={() =>
                    setLightboxIndex((lightboxIndex + 1) % safeImages.length)
                  }
                  className="absolute right-3 top-1/2 -translate-y-1/2 h-8 w-8 rounded-full"
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-border px-4 py-2 text-[11px] text-muted-foreground">
              <span>
                Image retrieved from web search. Verify licensing with the original publisher.
              </span>
              <span>
                {lightboxIndex + 1} / {safeImages.length}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
