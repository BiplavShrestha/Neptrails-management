"use client";

import { useEffect, useRef, useState } from "react";

import {
  primaryButtonClassName,
  secondaryButtonClassName,
} from "./management-shared";

const MAX_RECORDING_BYTES = 30 * 1024 * 1024;

type RecorderStatus =
  | "idle"
  | "requesting"
  | "recording"
  | "paused"
  | "processing"
  | "ready";

export function preferredCallRecordingMimeType(
  isTypeSupported: (mimeType: string) => boolean,
): string | null {
  return [
    "audio/webm;codecs=opus",
    "audio/ogg;codecs=opus",
    "audio/webm",
  ].find(isTypeSupported) ?? null;
}

export function formatRecordingDuration(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function BrowserCallRecorder({
  disabled,
  onFileReady,
  onUnsavedChange,
  resetToken,
}: {
  disabled: boolean;
  onFileReady: (file: File | null) => void;
  onUnsavedChange: (hasUnsavedRecording: boolean) => void;
  resetToken: number;
}) {
  const [status, setStatus] = useState<RecorderStatus>("idle");
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [fileSize, setFileSize] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const discardOnStopRef = useRef(false);

  useEffect(() => {
    if (status !== "recording") return;
    const timer = window.setInterval(
      () => setElapsedSeconds((current) => current + 1),
      1_000,
    );
    return () => window.clearInterval(timer);
  }, [status]);

  useEffect(() => {
    const hasUnsavedRecording = [
      "requesting",
      "recording",
      "paused",
      "processing",
      "ready",
    ].includes(status);
    onUnsavedChange(hasUnsavedRecording);

    if (!hasUnsavedRecording) return;
    function warnBeforeLeaving(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", warnBeforeLeaving);
    return () => window.removeEventListener("beforeunload", warnBeforeLeaving);
  }, [onUnsavedChange, status]);

  useEffect(() => {
    discardRecording();
    // resetToken deliberately controls an external successful-upload reset.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetToken]);

  useEffect(() => () => {
    const recorder = recorderRef.current;
    if (recorder) {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      if (recorder.state !== "inactive") recorder.stop();
    }
    stopStream();
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  function stopStream() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }

  function replacePreview(url: string | null) {
    setPreviewUrl((current) => {
      if (current) URL.revokeObjectURL(current);
      return url;
    });
  }

  async function startRecording() {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("This browser cannot record audio here. Use the audio file upload instead.");
      return;
    }

    const mimeType = preferredCallRecordingMimeType(MediaRecorder.isTypeSupported.bind(MediaRecorder));
    if (!mimeType) {
      setError("This browser does not support an accepted Opus WebM or Ogg recording. Use the audio file upload instead.");
      return;
    }

    setStatus("requesting");
    setElapsedSeconds(0);
    setFileSize(null);
    replacePreview(null);
    onFileReady(null);
    chunksRef.current = [];
    discardOnStopRef.current = false;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: false,
      });
      streamRef.current = stream;
      const recorder = new MediaRecorder(stream, { mimeType });
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        stopStream();
        recorderRef.current = null;

        if (discardOnStopRef.current) {
          discardOnStopRef.current = false;
          chunksRef.current = [];
          setStatus("idle");
          return;
        }

        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || mimeType });
        chunksRef.current = [];
        if (blob.size === 0) {
          setError("No audio was captured. Check microphone access and try again.");
          setStatus("idle");
          return;
        }
        if (blob.size > MAX_RECORDING_BYTES) {
          setError("The recording is larger than 30 MiB. Record a shorter call or upload a smaller file.");
          setStatus("idle");
          return;
        }

        const extension = blob.type.includes("ogg") ? "ogg" : "webm";
        const file = new File(
          [blob],
          `call-${new Date().toISOString().replaceAll(":", "-")}.${extension}`,
          { type: blob.type },
        );
        replacePreview(URL.createObjectURL(blob));
        setFileSize(file.size);
        onFileReady(file);
        setStatus("ready");
      };
      recorder.start(1_000);
      setStatus("recording");
    } catch (failure) {
      stopStream();
      recorderRef.current = null;
      setStatus("idle");
      const name = failure instanceof DOMException ? failure.name : "";
      setError(
        name === "NotAllowedError"
          ? "Microphone access was denied. Allow access in the browser or upload an audio file."
          : name === "NotFoundError"
            ? "No microphone was found. Connect one or upload an audio file."
            : "The microphone could not start. Check browser access and try again.",
      );
    }
  }

  function pauseRecording() {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state !== "recording") return;
    recorder.pause();
    setStatus("paused");
  }

  function resumeRecording() {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state !== "paused") return;
    recorder.resume();
    setStatus("recording");
  }

  function stopRecording() {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === "inactive") return;
    setStatus("processing");
    recorder.stop();
  }

  function discardRecording() {
    const recorder = recorderRef.current;
    onFileReady(null);
    replacePreview(null);
    setFileSize(null);
    setElapsedSeconds(0);
    setError(null);
    chunksRef.current = [];

    if (recorder && recorder.state !== "inactive") {
      discardOnStopRef.current = true;
      recorder.stop();
      setStatus("processing");
      return;
    }

    stopStream();
    recorderRef.current = null;
    setStatus("idle");
  }

  const active = status === "recording" || status === "paused";

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-950">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Record in this browser</p>
          <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">
            Recording begins only after you press Start and allow microphone access. Nothing is uploaded until the form below is confirmed.
          </p>
        </div>
        <p className="font-mono text-sm font-semibold tabular-nums text-slate-700 dark:text-slate-200">
          {formatRecordingDuration(elapsedSeconds)}
        </p>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {status === "idle" ? (
          <button className={primaryButtonClassName} disabled={disabled} onClick={() => void startRecording()} type="button">
            Start recording
          </button>
        ) : null}
        {status === "requesting" ? <p className="py-2 text-sm text-slate-600 dark:text-slate-400">Waiting for microphone permission…</p> : null}
        {status === "recording" ? (
          <button className={secondaryButtonClassName} disabled={disabled} onClick={pauseRecording} type="button">Pause</button>
        ) : null}
        {status === "paused" ? (
          <button className={secondaryButtonClassName} disabled={disabled} onClick={resumeRecording} type="button">Resume</button>
        ) : null}
        {active ? (
          <button className={primaryButtonClassName} disabled={disabled} onClick={stopRecording} type="button">Stop recording</button>
        ) : null}
        {status === "processing" ? <p className="py-2 text-sm text-slate-600 dark:text-slate-400">Preparing recording…</p> : null}
        {status === "ready" ? (
          <button className={secondaryButtonClassName} disabled={disabled} onClick={discardRecording} type="button">Discard and record again</button>
        ) : null}
      </div>

      {active ? (
        <p className="mt-3 text-sm font-medium text-red-700 dark:text-red-300" role="status">
          {status === "paused" ? "Recording paused" : "Recording in progress"}
        </p>
      ) : null}
      {previewUrl ? (
        <div className="mt-4">
          <p className="text-sm font-medium text-emerald-800 dark:text-emerald-300">
            Recording ready{fileSize === null ? "" : ` · ${(fileSize / 1024 / 1024).toFixed(1)} MiB`}
          </p>
          <audio className="mt-2 w-full" controls preload="metadata" src={previewUrl} aria-label="New call recording preview" />
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Review the audio, complete the consent fields, then confirm upload.</p>
        </div>
      ) : null}
      {error ? (
        <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
