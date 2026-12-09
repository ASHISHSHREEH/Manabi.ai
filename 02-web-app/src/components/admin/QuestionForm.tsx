"use client";

import { useEffect, useState } from "react";
import { Check, Plus, Trash2 } from "lucide-react";
import { adminRequest } from "@/components/admin/adminApi";
import type { AdminQuestionDetail } from "@/components/admin/types";

export const EXAMS = ["JFT", "N5", "N4", "N3", "N2", "N1"];
export const SECTIONS = ["vocabulary", "grammar", "reading", "listening"];

interface OptionDraft {
  text: string;
  is_correct: boolean;
  explanation: string;
}

interface FormState {
  exam_code: string;
  section: string;
  topic_tag: string;
  prompt: string;
  explanation: string;
  source: string;
  is_active: boolean;
  options: OptionDraft[];
}

const BLANK: FormState = {
  exam_code: "N4",
  section: "vocabulary",
  topic_tag: "general",
  prompt: "",
  explanation: "",
  source: "",
  is_active: true,
  options: [
    { text: "", is_correct: true, explanation: "" },
    { text: "", is_correct: false, explanation: "" },
  ],
};

interface QuestionFormProps {
  token: string;
  questionId: string | null;
  onDone: () => void;
  onCancel: () => void;
}

export function QuestionForm({ token, questionId, onDone, onCancel }: QuestionFormProps) {
  const [form, setForm] = useState<FormState>(BLANK);
  const [loading, setLoading] = useState(Boolean(questionId));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!questionId) return;
    let cancelled = false;
    adminRequest<AdminQuestionDetail>(`/api/v1/admin/questions/${questionId}`, token)
      .then((d) => {
        if (cancelled) return;
        setForm({
          exam_code: d.exam_code,
          section: d.section,
          topic_tag: d.topic_tag,
          prompt: d.prompt,
          explanation: d.explanation,
          source: d.source ?? "",
          is_active: d.is_active,
          options: d.options.map((o) => ({
            text: o.text,
            is_correct: o.is_correct,
            explanation: o.explanation ?? "",
          })),
        });
      })
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : "Load failed"))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [questionId, token]);

  function patch(p: Partial<FormState>) {
    setForm((f) => ({ ...f, ...p }));
  }
  function setOption(i: number, p: Partial<OptionDraft>) {
    setForm((f) => ({
      ...f,
      options: f.options.map((o, idx) => (idx === i ? { ...o, ...p } : o)),
    }));
  }
  function markCorrect(i: number) {
    setForm((f) => ({
      ...f,
      options: f.options.map((o, idx) => ({ ...o, is_correct: idx === i })),
    }));
  }
  function addOption() {
    setForm((f) =>
      f.options.length >= 8
        ? f
        : { ...f, options: [...f.options, { text: "", is_correct: false, explanation: "" }] },
    );
  }
  function removeOption(i: number) {
    setForm((f) => {
      if (f.options.length <= 2) return f;
      const options = f.options.filter((_, idx) => idx !== i);
      if (!options.some((o) => o.is_correct)) options[0].is_correct = true;
      return { ...f, options };
    });
  }

  async function save() {
    setError("");
    if (!form.prompt.trim()) return setError("Prompt is required.");
    if (form.options.some((o) => !o.text.trim()))
      return setError("Every option needs text (remove blanks).");
    if (form.options.filter((o) => o.is_correct).length !== 1)
      return setError("Mark exactly one option correct.");

    setSaving(true);
    try {
      const body = {
        exam_code: form.exam_code,
        section: form.section,
        topic_tag: form.topic_tag.trim() || "general",
        prompt: form.prompt,
        explanation: form.explanation,
        source: form.source.trim() || null,
        is_active: form.is_active,
        options: form.options.map((o) => ({
          text: o.text,
          is_correct: o.is_correct,
          explanation: o.explanation.trim() || null,
        })),
      };
      if (questionId) {
        await adminRequest(`/api/v1/admin/questions/${questionId}`, token, {
          method: "PUT",
          body: JSON.stringify(body),
        });
      } else {
        await adminRequest("/api/v1/admin/questions", token, {
          method: "POST",
          body: JSON.stringify(body),
        });
      }
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <div className="glass-card h-96 animate-pulse rounded-2xl" />;
  }

  const letters = ["A", "B", "C", "D", "E", "F", "G", "H"];

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      {/* Editor */}
      <div className="glass-card space-y-4 rounded-2xl p-6">
        <h2 className="text-sm font-bold text-white">
          {questionId ? "Edit question" : "New question"}
        </h2>

        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="text-xs font-semibold text-white/60">Exam</span>
            <select
              value={form.exam_code}
              onChange={(e) => patch({ exam_code: e.target.value })}
              className="mt-1 w-full rounded-xl border border-white/15 bg-slate-900 px-2.5 py-2 text-sm text-white focus:border-indigo-400 focus:outline-none"
            >
              {EXAMS.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-xs font-semibold text-white/60">Section</span>
            <select
              value={form.section}
              onChange={(e) => patch({ section: e.target.value })}
              className="mt-1 w-full rounded-xl border border-white/15 bg-slate-900 px-2.5 py-2 text-sm capitalize text-white focus:border-indigo-400 focus:outline-none"
            >
              {SECTIONS.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
        </div>

        <label className="block">
          <span className="text-xs font-semibold text-white/60">Topic tag</span>
          <input
            value={form.topic_tag}
            onChange={(e) => patch({ topic_tag: e.target.value })}
            className="mt-1 w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm text-white focus:border-indigo-400 focus:outline-none"
          />
        </label>

        <label className="block">
          <span className="text-xs font-semibold text-white/60">Prompt</span>
          <textarea
            value={form.prompt}
            onChange={(e) => patch({ prompt: e.target.value })}
            rows={3}
            className="mt-1 w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm text-white focus:border-indigo-400 focus:outline-none"
          />
        </label>

        <div className="space-y-2">
          <span className="text-xs font-semibold text-white/60">
            Options (pick the correct one)
          </span>
          {form.options.map((o, i) => (
            <div key={i} className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => markCorrect(i)}
                title="Mark correct"
                className={`flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full border text-xs font-bold ${
                  o.is_correct
                    ? "border-emerald-400 bg-emerald-500 text-white"
                    : "border-white/20 text-white/50"
                }`}
              >
                {o.is_correct ? <Check className="h-4 w-4" /> : letters[i]}
              </button>
              <input
                value={o.text}
                onChange={(e) => setOption(i, { text: e.target.value })}
                placeholder={`Choice ${letters[i]}`}
                className="flex-1 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-sm text-white placeholder-white/30 focus:border-indigo-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => removeOption(i)}
                disabled={form.options.length <= 2}
                className="shrink-0 cursor-pointer rounded-lg p-1.5 text-white/45 hover:bg-white/10 hover:text-rose-400 disabled:opacity-30"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={addOption}
            disabled={form.options.length >= 8}
            className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-indigo-300 hover:underline disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" /> Add option
          </button>
        </div>

        <label className="block">
          <span className="text-xs font-semibold text-white/60">Explanation</span>
          <textarea
            value={form.explanation}
            onChange={(e) => patch({ explanation: e.target.value })}
            rows={2}
            className="mt-1 w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm text-white focus:border-indigo-400 focus:outline-none"
          />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="text-xs font-semibold text-white/60">Source</span>
            <input
              value={form.source}
              onChange={(e) => patch({ source: e.target.value })}
              className="mt-1 w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm text-white focus:border-indigo-400 focus:outline-none"
            />
          </label>
          <label className="mt-6 flex items-center gap-2 text-sm text-white/80">
            <input
              type="checkbox"
              checked={form.is_active}
              onChange={(e) => patch({ is_active: e.target.checked })}
              className="h-4 w-4 accent-indigo-500"
            />
            Published (active)
          </label>
        </div>

        {error && (
          <p className="rounded-xl border border-rose-500/30 bg-rose-500/15 px-3 py-2 text-xs font-medium text-rose-200">
            {error}
          </p>
        )}

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={save}
            disabled={saving}
            className="cursor-pointer rounded-xl bg-gradient-to-r from-indigo-500 to-violet-500 px-4 py-2 text-sm font-semibold text-white shadow-md shadow-indigo-500/20 disabled:opacity-50"
          >
            {saving ? "Saving…" : questionId ? "Save changes" : "Create question"}
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="cursor-pointer rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-sm font-semibold text-white/80 hover:bg-white/10"
          >
            Cancel
          </button>
        </div>
      </div>

      {/* Student preview */}
      <div className="glass-card space-y-3 rounded-2xl p-6">
        <p className="text-xs font-semibold uppercase tracking-wide text-white/45">
          Student preview
        </p>
        <div className="rounded-xl border border-white/10 bg-black/30 p-4">
          <div className="mb-2 flex gap-1.5 text-[11px] font-semibold">
            <span className="rounded bg-indigo-500/25 px-1.5 py-0.5 text-indigo-200">
              {form.exam_code}
            </span>
            <span className="rounded bg-white/10 px-1.5 py-0.5 capitalize text-white/70">
              {form.section}
            </span>
          </div>
          <p className="jp-text text-sm font-semibold text-white">
            {form.prompt || "Your prompt will appear here…"}
          </p>
          <div className="mt-3 space-y-2">
            {form.options.map((o, i) => (
              <div
                key={i}
                className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-sm ${
                  o.is_correct
                    ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-200"
                    : "border-white/10 bg-white/[0.03] text-white/80"
                }`}
              >
                <span className="font-bold">{letters[i]}.</span>
                <span className="jp-text">{o.text || "…"}</span>
                {o.is_correct && <Check className="ml-auto h-4 w-4 text-emerald-400" />}
              </div>
            ))}
          </div>
          {form.explanation && (
            <p className="mt-3 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white/70">
              {form.explanation}
            </p>
          )}
        </div>
        <p className="text-[11px] text-white/45">
          The green option is the correct answer (admin-only — students never see it until
          after they answer).
        </p>
      </div>
    </div>
  );
}
