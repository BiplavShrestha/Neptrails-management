"use client";

import { Loader2, Search, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import {
  buildGlobalDiscoverySearchUrls,
  canRunGlobalDiscoverySearch,
} from "@/lib/global-discovery-search";

type SearchResult = {
  id: string;
  fid: number;
  sourceDiscoveryId: string | null;
  propertyName: string | null;
  name: string | null;
  address: string | null;
  status: string;
  primaryPhone: string | null;
};

type SearchResponse = {
  discoveries?: SearchResult[];
};

export function GlobalDiscoverySearch() {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isOpen) return;

    const previousOverflow = document.body.style.overflow;
    const trigger = triggerRef.current;
    document.body.style.overflow = "hidden";
    inputRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setIsOpen(false);
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
      trigger?.focus();
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const urls = buildGlobalDiscoverySearchUrls(query);
    if (!urls.length) return;

    const controller = new AbortController();
    const timeout = window.setTimeout(async () => {
      setIsLoading(true);
      setError(null);

      try {
        const responses = await Promise.all(urls.map(async (url) => {
          const response = await fetch(url, {
            cache: "no-store",
            signal: controller.signal,
          });
          const body = (await response.json().catch(() => null)) as
            | (SearchResponse & { message?: string })
            | null;
          if (!response.ok) {
            throw new Error(body?.message ?? "Search is temporarily unavailable.");
          }
          return Array.isArray(body?.discoveries) ? body.discoveries : [];
        }));
        const unique = new Map<string, SearchResult>();
        for (const result of responses.flat()) {
          if (!unique.has(result.id)) unique.set(result.id, result);
        }
        setResults([...unique.values()].slice(0, 8));
      } catch (fetchError) {
        if (fetchError instanceof DOMException && fetchError.name === "AbortError") return;
        setResults([]);
        setError(fetchError instanceof Error ? fetchError.message : "Search is temporarily unavailable.");
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    }, 250);

    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [isOpen, query]);

  function closeSearch() {
    setIsOpen(false);
  }

  function changeQuery(value: string) {
    setQuery(value);
    if (!canRunGlobalDiscoverySearch(value)) {
      setResults([]);
      setError(null);
      setIsLoading(false);
    }
  }

  return (
    <>
      <button
        aria-haspopup="dialog"
        className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 dark:focus-visible:ring-offset-slate-900 sm:px-3"
        onClick={() => setIsOpen(true)}
        ref={triggerRef}
        type="button"
      >
        <Search aria-hidden="true" className="h-4 w-4" />
        <span className="hidden md:inline">Search</span>
        <span className="sr-only md:hidden">Search discoveries</span>
      </button>

      {isOpen ? (
        <div className="fixed inset-0 z-[70] flex items-start justify-center px-4 pt-[10vh] sm:pt-[14vh]">
          <button
            aria-label="Close Discovery search"
            className="absolute inset-0 cursor-default bg-slate-950/60 backdrop-blur-sm"
            onClick={closeSearch}
            type="button"
          />
          <section
            aria-label="Search discoveries"
            aria-modal="true"
            className="relative z-10 w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
            role="dialog"
          >
            <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <Search aria-hidden="true" className="h-5 w-5 shrink-0 text-slate-400" />
              <label className="sr-only" htmlFor="global-discovery-search">
                Search by FID, property name, phone, source ID, address, or details
              </label>
              <input
                autoComplete="off"
                className="min-w-0 flex-1 bg-transparent py-2 text-base text-slate-950 outline-none placeholder:text-slate-400 dark:text-slate-100"
                id="global-discovery-search"
                onChange={(event) => changeQuery(event.target.value)}
                placeholder="Search FID, property, phone, source ID…"
                ref={inputRef}
                type="search"
                value={query}
              />
              {isLoading ? <Loader2 aria-label="Searching" className="h-5 w-5 animate-spin text-emerald-600" /> : null}
              <button
                aria-label="Close search"
                className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 dark:hover:bg-slate-800 dark:hover:text-white"
                onClick={closeSearch}
                type="button"
              >
                <X aria-hidden="true" className="h-5 w-5" />
              </button>
            </div>

            <div aria-live="polite" className="max-h-[55vh] min-h-32 overflow-y-auto p-3">
              {!canRunGlobalDiscoverySearch(query) ? (
                <p className="px-3 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                  Enter at least two characters. You can search by FID, property name, phone, source ID, address, or details.
                </p>
              ) : error ? (
                <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
                  {error}
                </p>
              ) : !isLoading && results.length === 0 ? (
                <p className="px-3 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                  No matching discoveries found.
                </p>
              ) : (
                <ul className="space-y-2">
                  {results.map((result) => (
                    <li key={result.id}>
                      <Link
                        className="block rounded-xl border border-transparent px-4 py-3 transition hover:border-emerald-200 hover:bg-emerald-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 dark:hover:border-emerald-900 dark:hover:bg-emerald-950/30"
                        href={`/app/discoveries/${result.id}`}
                        onClick={closeSearch}
                      >
                        <div className="flex items-start justify-between gap-4">
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-slate-950 dark:text-slate-100">
                              {result.propertyName ?? result.name ?? `Discovery ${result.fid}`}
                            </p>
                            <p className="mt-1 truncate text-xs text-slate-500 dark:text-slate-400">
                              FID {result.fid}
                              {result.sourceDiscoveryId ? ` · Source ${result.sourceDiscoveryId}` : ""}
                              {result.address ? ` · ${result.address}` : ""}
                            </p>
                            {result.primaryPhone ? (
                              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                                {result.primaryPhone}
                              </p>
                            ) : null}
                          </div>
                          <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            {result.status.replaceAll("_", " ")}
                          </span>
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>
      ) : null}
    </>
  );
}
