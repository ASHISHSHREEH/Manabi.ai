"use client";

import { useCallback, useEffect, useState } from "react";
import { Archive, ArchiveRestore, FileUp, Pencil, Plus, RefreshCw, Search, Trash2 } from "lucide-react";
import { adminRequest } from "@/components/admin/adminApi";
import { CsvImportPanel } from "@/components/admin/CsvImportPanel";
import { QuestionDoubts } from "@/components/admin/QuestionDoubts";
import { EXAMS, QuestionForm, SECTIONS } from "@/components/admin/QuestionForm";
import type { AdminQuestionListItem, AdminQuestionPage } from "@/components/admin/types";

interface QuestionsViewProps {
  token: string;
}

type Mode = { kind: "list" } | { kind: "form"; id: string | null } | { kind: "import" };

const PAGE_SIZE = 25;

export function QuestionsView({ token }: QuestionsViewProps) {
  const [mode, setMode] = useState<Mode>({ kind: "list" });
  const [items, setItems] = useState<AdminQuestionListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [exam, setExam] = useState("ALL");
  const [section, setSection] = useState("all");
  const [status, setStatus] = useState("all");
  const [query, setQuery] = useState("");
  const [applied, setApplied] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(
    async (nextOffset: number, q: string) => {
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams({
          exam,
          section,
          status,
          limit: String(PAGE_SIZE),
          offset: String(nextOffset),
        });
        if (q.trim()) params.set("q", q.trim());
        const page = await adminRequest<AdminQuestionPage>(
          `/api/v1/admin/questions?${params.toString()}`,
          token,
        );
        setItems(page.items);
        setTotal(page.total);
        setOffset(nextOffset);
        setApplied(q.trim());
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not load questions.");
      } finally {
        setLoading(false);
      }
    },
    [token, exam, section, status],
  );

  useEffect(() => {
    if (mode.kind === "list") load(0, applied);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode.kind, exam, section, status]);

  async function archive(q: AdminQuestionListItem) {
    setBusyId(q.id);
    try {
      await adminRequest(`/api/v1/admin/questions/${q.id}/archive`, token, {
        method: "POST",
        body: JSON.stringify({ is_active: !q.is_active }),
      });
      load(offset, applied);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Action failed.");
    } finally {
      setBusyId(null);
    }
  }

  async function remove(q: AdminQuestionListItem) {
    if (!window.confirm(`Delete question ${q.id}? This can't be undone.`)) return;
    setBusyId(q.id);
    setError("");
    try {
      await adminRequest(`/api/v1/admin/questions/${q.id}`, token, { method: "DELETE" });
      load(offset, applied);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Delete failed.");
    } finally {
      setBusyId(null);
    }
  }

  if (mode.kind === "form") {
    return (
      <QuestionForm
        token={token}
        questionId={mode.id}
        onDone={() => setMode({ kind: "list" })}
        onCancel={() => setMode({ kind: "list" })}
      />
    );
  }
  if (mode.kind === "import") {
    return (
      <CsvImportPanel
        token={token}
        onImported={() => load(0, applied)}
        onClose={() => setMode({ kind: "list" })}
      />
    );
  }

  const end = Math.min(offset + PAGE_SIZE, total);

  return (
    <div className="space-y-4">
      <QuestionDoubts token={token} onEdit={(id) => setMode({ kind: "form", id })} />
      <div className="flex flex-wrap items-center gap-2">
        <select
          value={exam}
          onChange={(e) => setExam(e.target.value)}
          className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 focus:border-brand focus:outline-none"
        >
          <option value="ALL">All exams</option>
          {EXAMS.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <select
          value={section}
          onChange={(e) => setSection(e.target.value)}
          className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold capitalize text-slate-700 focus:border-brand focus:outline-none"
        >
          <option value="all">All sections</option>
          {SECTIONS.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 focus:border-brand focus:outline-none"
        >
          <option value="all">All status</option>
          <option value="active">Published</option>
          <option value="archived">Archived</option>
        </select>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            load(0, query);
          }}
          className="relative min-w-[160px] flex-1"
        >
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search prompt text"
            className="w-full rounded-xl border border-slate-200 bg-white py-1.5 pl-9 pr-3 text-sm text-slate-900 placeholder-slate-400 focus:border-brand focus:outline-none"
          />
        </form>

        <button
          type="button"
          onClick={() => setMode({ kind: "import" })}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <FileUp className="h-3.5 w-3.5" /> Import CSV
        </button>
        <button
          type="button"
          onClick={() => setMode({ kind: "form", id: null })}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-brand px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-brand-strong"
        >
          <Plus className="h-3.5 w-3.5" /> New question
        </button>
      </div>

      {error && (
        <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
          {error}
        </p>
      )}

      <div className="flex items-center justify-between">
        <p className="text-xs text-slate-500">
          {total === 0 ? "No questions" : `${offset + 1}–${end} of ${total}`}
        </p>
        <button
          type="button"
          onClick={() => load(offset, applied)}
          disabled={loading}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
        </button>
      </div>

      <div className="admin-card overflow-x-auto rounded-2xl">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3 font-semibold">Prompt</th>
              <th className="px-4 py-3 font-semibold">Exam</th>
              <th className="px-4 py-3 font-semibold">Section</th>
              <th className="px-4 py-3 font-semibold">Status</th>
              <th className="px-4 py-3 text-right font-semibold">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading && items.length === 0 &&
              Array.from({ length: 6 }).map((_, i) => (
                <tr key={`sk-${i}`}>
                  {Array.from({ length: 5 }).map((_, c) => (
                    <td key={c} className="px-4 py-3">
                      <div className="h-3.5 w-full max-w-[180px] animate-pulse rounded bg-slate-100" />
                    </td>
                  ))}
                </tr>
              ))}
            {items.map((q) => (
              <tr key={q.id} className="hover:bg-slate-50/80">
                <td className="max-w-[320px] px-4 py-3">
                  <p className="truncate font-medium text-nav" title={q.prompt}>
                    {q.prompt}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {q.id} · {q.option_count} options
                    {q.has_correct ? "" : " · ⚠ no correct answer"}
                  </p>
                </td>
                <td className="px-4 py-3 text-slate-700">{q.exam_code}</td>
                <td className="px-4 py-3 capitalize text-slate-700">{q.section}</td>
                <td className="px-4 py-3">
                  <span
                    className={`text-xs font-semibold ${
                      q.is_active ? "text-emerald-700" : "text-slate-400"
                    }`}
                  >
                    {q.is_active ? "published" : "archived"}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <div className="flex items-center justify-end gap-1">
                    <button
                      type="button"
                      onClick={() => setMode({ kind: "form", id: q.id })}
                      title="Edit"
                      className="cursor-pointer rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-brand"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      disabled={busyId === q.id}
                      onClick={() => archive(q)}
                      title={q.is_active ? "Archive" : "Unarchive"}
                      className="cursor-pointer rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-amber-600 disabled:opacity-40"
                    >
                      {q.is_active ? (
                        <Archive className="h-4 w-4" />
                      ) : (
                        <ArchiveRestore className="h-4 w-4" />
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === q.id}
                      onClick={() => remove(q)}
                      title="Delete"
                      className="cursor-pointer rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-rose-600 disabled:opacity-40"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {items.length === 0 && !loading && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-sm text-slate-400">
                  No questions match these filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => load(Math.max(0, offset - PAGE_SIZE), applied)}
          disabled={loading || offset === 0}
          className="cursor-pointer rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
        >
          Previous
        </button>
        <button
          type="button"
          onClick={() => load(offset + PAGE_SIZE, applied)}
          disabled={loading || end >= total}
          className="cursor-pointer rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
        >
          Next
        </button>
      </div>
    </div>
  );
}
