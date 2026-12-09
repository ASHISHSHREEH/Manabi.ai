"use client";

import { useRef, useState } from "react";
import { Download, FileUp, Upload } from "lucide-react";
import { API_BASE } from "@/lib/apiBase";
import { adminRequest } from "@/components/admin/adminApi";
import type { CsvImportResult } from "@/components/admin/types";

interface CsvImportPanelProps {
  token: string;
  onImported: () => void;
  onClose: () => void;
}

export function CsvImportPanel({ token, onImported, onClose }: CsvImportPanelProps) {
  const [csv, setCsv] = useState("");
  const [result, setResult] = useState<CsvImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  async function downloadTemplate() {
    setError("");
    try {
      const res = await fetch(`${API_BASE}/api/v1/admin/questions/import/template`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        let detail = `Download failed (${res.status})`;
        try {
          const body = (await res.json()) as { detail?: string };
          if (body?.detail) detail = body.detail;
        } catch {
          /* non-json */
        }
        throw new Error(detail);
      }
      const text = await res.text();
      const blob = new Blob([text], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "manabi-question-template.csv";
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not download the template.");
    }
  }

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 5_000_000) {
      setError("CSV file is too large (max 5 MB).");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setError("");
      setResult(null);
      setCsv(String(reader.result ?? ""));
    };
    reader.readAsText(file);
  }

  async function run(commit: boolean) {
    if (!csv.trim()) return setError("Paste CSV or choose a file first.");
    setBusy(true);
    setError("");
    try {
      const r = await adminRequest<CsvImportResult>(
        "/api/v1/admin/questions/import",
        token,
        { method: "POST", body: JSON.stringify({ csv_text: csv, commit }) },
      );
      setResult(r);
      if (r.committed) onImported();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Import failed.");
    } finally {
      setBusy(false);
    }
  }

  const hasErrors = (result?.error_rows ?? 0) > 0;

  return (
    <div className="glass-card max-w-3xl space-y-4 rounded-2xl p-6">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-bold text-white">Import questions from CSV</h2>
        <button
          type="button"
          onClick={onClose}
          className="cursor-pointer text-xs font-semibold text-white/60 hover:text-white hover:underline"
        >
          Back to list
        </button>
      </div>

      <p className="text-xs text-white/60">
        One question per row. Columns:{" "}
        <code className="text-indigo-300">
          exam_code, section, topic_tag, prompt, explanation, source, choice_a…choice_d, correct
        </code>{" "}
        (correct = A–D). Validate first — nothing is written until you Import, and a file
        with any error row imports nothing.
      </p>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={downloadTemplate}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-white/80 hover:bg-white/10"
        >
          <Download className="h-3.5 w-3.5" /> Download template
        </button>
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-white/80 hover:bg-white/10"
        >
          <FileUp className="h-3.5 w-3.5" /> Choose .csv file
        </button>
        <input ref={fileRef} type="file" accept=".csv,text/csv" onChange={onFile} className="hidden" />
      </div>

      <textarea
        value={csv}
        onChange={(e) => {
          setCsv(e.target.value);
          setResult(null);
        }}
        rows={8}
        placeholder="Paste CSV here, or choose a file above…"
        className="w-full rounded-xl border border-white/15 bg-black/30 px-3 py-2 font-mono text-xs text-white placeholder-white/30 focus:border-indigo-400 focus:outline-none"
      />

      {error && (
        <p className="rounded-xl border border-rose-500/30 bg-rose-500/15 px-3 py-2 text-xs font-medium text-rose-200">
          {error}
        </p>
      )}

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => run(false)}
          disabled={busy}
          className="cursor-pointer rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-sm font-semibold text-white/85 hover:bg-white/10 disabled:opacity-50"
        >
          {busy ? "Checking…" : "Validate (dry run)"}
        </button>
        <button
          type="button"
          onClick={() => run(true)}
          disabled={busy || !result || hasErrors}
          title={hasErrors ? "Fix all errors first" : "Import valid rows"}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-500 px-4 py-2 text-sm font-semibold text-white shadow-md shadow-indigo-500/20 disabled:opacity-50"
        >
          <Upload className="h-4 w-4" /> Import
        </button>
      </div>

      {result && (
        <div
          className={`rounded-xl border p-3 text-sm ${
            result.committed
              ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-200"
              : hasErrors
                ? "border-rose-500/30 bg-rose-500/15 text-rose-200"
                : "border-white/15 bg-white/5 text-white/80"
          }`}
        >
          <p className="font-semibold">
            {result.committed
              ? `Imported ${result.imported} question${result.imported === 1 ? "" : "s"}.`
              : `${result.valid_rows} valid, ${result.error_rows} with errors (of ${result.total_rows} rows).`}
          </p>
          {result.errors.length > 0 && (
            <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto text-xs">
              {result.errors.map((e) => (
                <li key={e.row}>
                  <span className="font-semibold">Row {e.row}:</span> {e.errors.join("; ")}
                </li>
              ))}
            </ul>
          )}
          {!result.committed && !hasErrors && (
            <p className="mt-1 text-xs">Looks good — click <strong>Import</strong> to write these.</p>
          )}
        </div>
      )}
    </div>
  );
}
