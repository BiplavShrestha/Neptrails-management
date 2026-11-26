"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { formatWorkflowStatus } from "@/lib/discovery-workflow";

type RecentDiscovery = {
  id: string;
  fid: number;
  propertyName: string | null;
  name: string | null;
  area: { name: string } | null;
  status: string;
  updatedAt: string;
};

type ListResponse = { discoveries: RecentDiscovery[] };
type Result = {
  revision: number;
  discoveries: RecentDiscovery[];
  error: string | null;
};

const RECENT_DISCOVERIES_URL = "/api/discoveries?page=1&pageSize=8&sortBy=updatedAt&sortOrder=desc";

function formatUpdatedAt(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown";
  return new Intl.DateTimeFormat("en-NP", {
    dateStyle: "medium",
    timeZone: "Asia/Kathmandu",
  }).format(date);
}

export function RecentDiscoveries() {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const current = result?.revision === revision ? result : null;

  useEffect(() => {
    const controller = new AbortController();

    void fetch(RECENT_DISCOVERIES_URL, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("Could not load recent discoveries.");
        const body = (await response.json()) as ListResponse;
        if (!Array.isArray(body.discoveries)) throw new Error("Could not load recent discoveries.");
        if (!controller.signal.aborted) {
          setResult({ revision, discoveries: body.discoveries, error: null });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setResult({ revision, discoveries: [], error: "Could not load recent discoveries." });
        }
      });

    return () => controller.abort();
  }, [revision]);

  return (
    <section
      aria-label="Recent discoveries"
      className="mt-7 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800 sm:px-6">
        <div>
          <h2 className="text-lg font-semibold text-slate-950 dark:text-slate-100">Recent discoveries</h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">The eight most recently updated records.</p>
        </div>
        <Link
          className="shrink-0 text-sm font-semibold text-emerald-800 hover:underline dark:text-emerald-300"
          href="/app/discoveries"
        >
          View all discoveries <span aria-hidden="true">→</span>
        </Link>
      </div>

      {current === null ? (
        <div className="space-y-3 p-5 sm:p-6" role="status" aria-live="polite">
          <span className="sr-only">Loading recent discoveries…</span>
          <div aria-hidden="true" className="space-y-3 motion-safe:animate-pulse">
            {Array.from({ length: 5 }, (_, index) => (
              <div className="h-5 rounded bg-slate-200 dark:bg-slate-800" key={index} />
            ))}
          </div>
        </div>
      ) : current.error ? (
        <div className="p-5 text-sm text-rose-800 dark:text-rose-300 sm:p-6" role="alert">
          <p>{current.error}</p>
          <button
            className="mt-3 rounded-md border border-current px-3 py-2 font-semibold"
            onClick={() => setRevision((value) => value + 1)}
            type="button"
          >
            Retry
          </button>
        </div>
      ) : current.discoveries.length === 0 ? (
        <p className="px-5 py-10 text-sm text-slate-600 dark:text-slate-400 sm:px-6">No discoveries have been added yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="app-recent-table w-full text-left text-sm">
            <thead>
              <tr>
                <th className="px-5 py-3 sm:px-6" scope="col">FID</th>
                <th className="px-4 py-3" scope="col">Property</th>
                <th className="px-4 py-3" scope="col">Area</th>
                <th className="px-4 py-3" scope="col">Status</th>
                <th className="px-5 py-3 sm:px-6" scope="col">Updated</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {current.discoveries.map((discovery) => (
                <tr key={discovery.id}>
                  <td className="whitespace-nowrap px-5 py-3 font-mono text-xs text-slate-600 dark:text-slate-400 sm:px-6">{discovery.fid}</td>
                  <td className="min-w-48 px-4 py-3">
                    <Link className="font-semibold text-slate-950 hover:text-emerald-800 dark:text-slate-100 dark:hover:text-emerald-300" href={`/app/discoveries/${discovery.id}`}>
                      {discovery.propertyName ?? discovery.name ?? `Discovery ${discovery.fid}`}
                    </Link>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-700 dark:text-slate-300">{discovery.area?.name ?? "Unassigned"}</td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <span className={`inline-flex rounded-md px-2 py-1 text-xs font-medium ${discovery.status === "REJECTED" ? "bg-rose-50 text-rose-800 dark:bg-rose-950 dark:text-rose-300" : "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"}`}>
                      {formatWorkflowStatus(discovery.status)}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-5 py-3 text-slate-600 dark:text-slate-400 sm:px-6">{formatUpdatedAt(discovery.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
