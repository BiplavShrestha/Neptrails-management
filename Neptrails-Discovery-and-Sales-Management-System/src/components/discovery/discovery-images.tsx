"use client";

import { useState } from "react";
import { discoveryImageUrl, localImageReference, type ImageCollection } from "@/lib/discovery-fields";

export function DiscoveryPhoto({ discoveryId, collection, index, alt, compact = false }: {
  discoveryId: string; collection: ImageCollection; index: number; alt: string; compact?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) return <span className="flex min-h-20 items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800 p-2 text-xs text-slate-500 dark:text-slate-400">Image unavailable</span>;
  return <a className="block overflow-hidden rounded-lg bg-slate-100 dark:bg-slate-800 focus-visible:outline-2 focus-visible:outline-emerald-700" href={discoveryImageUrl(discoveryId, collection, index, "preview")} target="_blank" rel="noreferrer" aria-label={`Open ${alt}`}>
    {/* Authenticated images use the session cookie directly; the Next optimizer does not forward it. */}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={discoveryImageUrl(discoveryId, collection, index)} alt={alt} width={compact ? 80 : 320} height={compact ? 64 : 240} loading="lazy" decoding="async" onError={() => setFailed(true)} className={compact ? "h-16 w-20 object-cover" : "h-44 w-full object-contain"} />
  </a>;
}

export function DiscoveryImageGallery({ discoveryId, collection, label, value }: {
  discoveryId: string; collection: ImageCollection; label: string; value: unknown;
}) {
  const entries = Array.isArray(value) ? value : [];
  const images = entries.flatMap((entry, index) => localImageReference(entry) ? [{ index }] : []);
  const unsupported = entries.length - images.length;
  return <section className="rounded-xl border border-slate-200 dark:border-slate-800 p-4">
    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{label} <span className="font-normal text-slate-500 dark:text-slate-400">({images.length})</span></h3>
    {images.length ? <div className="mt-3 grid grid-cols-2 gap-3">{images.map(({ index }) => <DiscoveryPhoto key={`${discoveryId}-${collection}-${index}-${JSON.stringify(entries[index])}`} discoveryId={discoveryId} collection={collection} index={index} alt={`${label} ${index + 1}`} />)}</div> : <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">No images to display.</p>}
    {unsupported > 0 || (value != null && !Array.isArray(value)) ? <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">Some saved references cannot be previewed.</p> : null}
  </section>;
}
