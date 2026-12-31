"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { ClipboardList, History, LogOut, Mail, NotebookPen, Sparkles, Trash2 } from "lucide-react";
import { adminRequest } from "@/components/admin/adminApi";
import { useAdminData } from "@/components/admin/useAdminData";
import type { AdminUser, StudentSupportInfo, SupportOpenMock } from "@/components/admin/types";

interface StudentSupportToolsProps {
  token: string;
  student: AdminUser;
  /** The account itself changed (email, sessions), so the list above must reload. */
  onChanged: () => void;
}

const BUTTON =
  "inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40";

function when(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function Card({ icon: Icon, title, children }: { icon: typeof Mail; title: string; children: ReactNode }) {
  return (
    <section className="admin-card min-w-0 rounded-2xl p-5 sm:p-6">
      <h3 className="flex items-center gap-2 text-sm font-bold text-nav">
        <Icon className="h-4 w-4 text-brand" aria-hidden="true" /> {title}
      </h3>
      <div className="mt-3">{children}</div>
    </section>
  );
}

export function StudentSupportTools({ token, student, onChanged }: StudentSupportToolsProps) {
  const base = `/api/v1/admin/users/${student.id}/support`;
  // Reloads when the account changes too, so the history shows a rename or a new password.
  const loaded = useAdminData<StudentSupportInfo>(
    base,
    token,
    `${student.email}|${student.display_name}|${student.is_active}`,
  );
  const [updated, setUpdated] = useState<{ from: StudentSupportInfo | null; info: StudentSupportInfo } | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  // Every action answers with the new state; a later reload is newer than that.
  const info = updated && updated.from === loaded.data ? updated.info : loaded.data;

  async function act(path: string, message: string, body?: object, method = "POST"): Promise<boolean> {
    setBusy(true);
    setError("");
    setDone("");
    try {
      const next = await adminRequest<StudentSupportInfo>(`${base}${path}`, token, {
        method,
        body: body && JSON.stringify(body),
      });
      setUpdated({ from: loaded.data, info: next });
      setDone(message);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "That did not work. Please try again.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    if (
      !window.confirm(
        `Sign ${student.email} out on every phone and computer? Their password stays the same.`,
      )
    )
      return;
    if (await act("/sign-out", "Signed out everywhere.")) onChanged();
  }

  async function changeEmail() {
    const email = window.prompt(
      `New email for ${student.display_name}. They sign in with it from now on:`,
      student.email,
    )?.trim();
    if (!email || email.toLowerCase() === student.email) return;
    if (await act("/email", `Email changed to ${email.toLowerCase()}.`, { email })) onChanged();
  }

  async function closeMock(mock: SupportOpenMock, grade: boolean) {
    const question = grade
      ? `Finish this ${mock.exam_code} mock now? The ${mock.answered} answers so far are graded and the other questions count as empty.`
      : `Throw away this ${mock.exam_code} mock? The ${mock.answered} answers in it will not count, and it cannot be brought back.`;
    if (!window.confirm(question)) return;
    await act(`/mocks/${mock.id}/close`, grade ? "Mock graded." : "Mock thrown away.", { grade });
  }

  async function addNote(e: FormEvent) {
    e.preventDefault();
    if (note.trim() && (await act("/notes", "Note saved.", { body: note }))) setNote("");
  }

  if (!info) {
    return loaded.error ? (
      <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">
        {loaded.error}{" "}
        <button type="button" onClick={loaded.reload} className="cursor-pointer font-semibold underline">
          Try again
        </button>
      </div>
    ) : (
      <div className="admin-card h-40 animate-pulse rounded-2xl" />
    );
  }

  const left = Math.max(0, info.ai_daily_limit - info.ai_used_today);

  return (
    <div className="space-y-4">
      {(error || done) && (
        <p
          role={error ? "alert" : "status"}
          className={`rounded-xl border px-3 py-2 text-sm font-medium ${
            error
              ? "border-rose-200 bg-rose-50 text-rose-700"
              : "border-emerald-200 bg-emerald-50 text-emerald-700"
          }`}
        >
          {error || done}
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card icon={Mail} title="Signing in">
          <p className="text-xs text-slate-600">
            Fix a mistyped email, or sign the student out if they lost their phone or used a
            shared computer.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={changeEmail} className={BUTTON}>
              <Mail className="h-3.5 w-3.5" /> Change email
            </button>
            <button type="button" disabled={busy} onClick={signOut} className={BUTTON}>
              <LogOut className="h-3.5 w-3.5" /> Sign out everywhere
            </button>
          </div>
        </Card>

        <Card icon={Sparkles} title="Ask Manabi AI">
          <p className="text-xs text-slate-600">
            <strong className="text-slate-900">{info.ai_used_today}</strong> of{" "}
            {info.ai_daily_limit} new explanations used in the last 24 hours, {left} left.
          </p>
          <div className="mt-3">
            <button
              type="button"
              disabled={busy || info.ai_used_today === 0}
              onClick={() =>
                act("/reset-ai", `They can ask for ${info.ai_daily_limit} new explanations again.`)
              }
              className={BUTTON}
            >
              <Sparkles className="h-3.5 w-3.5" /> Give a new allowance
            </button>
          </div>
        </Card>
      </div>

      <Card icon={ClipboardList} title="Open mock exams">
        {info.open_mocks.length === 0 ? (
          <p className="text-xs text-slate-500">No mock is open right now.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {info.open_mocks.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0 text-sm text-slate-700">
                  <p className="font-semibold text-nav">
                    {m.exam_code}
                    {m.section && <span className="capitalize"> · {m.section}</span>}
                  </p>
                  <p className="text-xs text-slate-500">
                    Started {when(m.started_at)} · {m.answered} of {m.questions} answered ·{" "}
                    {Math.ceil(m.remaining_sec / 60)} min left{m.paused && " (paused)"}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={busy} onClick={() => closeMock(m, true)} className={BUTTON}>
                    Finish and grade
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => closeMock(m, false)}
                    className={BUTTON.replace("text-slate-700", "text-rose-700")}
                  >
                    Throw away
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card icon={NotebookPen} title="Private notes">
          <form onSubmit={addNote}>
            <textarea
              rows={2}
              value={note}
              maxLength={2000}
              onChange={(e) => setNote(e.target.value)}
              aria-label="New note"
              placeholder="Write something to remember. Students never see it."
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder-slate-400 focus:border-brand focus:ring-2 focus:ring-brand/15 focus:outline-none"
            />
            <button type="submit" disabled={busy || !note.trim()} className={`${BUTTON} mt-2`}>
              Save note
            </button>
          </form>
          <ul className="mt-3 max-h-80 divide-y divide-slate-100 overflow-y-auto">
            {info.notes.map((n) => (
              <li key={n.id} className="flex items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="whitespace-pre-line break-words text-sm text-slate-800">{n.body}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    {when(n.created_at)} · {n.author_email}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  aria-label="Delete note"
                  title="Delete note"
                  onClick={() => {
                    if (window.confirm("Delete this note?"))
                      void act(`/notes/${n.id}`, "Note deleted.", undefined, "DELETE");
                  }}
                  className="shrink-0 cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-rose-600 disabled:opacity-40"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        </Card>

        <Card icon={History} title="What admins did">
          {info.history.length === 0 ? (
            <p className="text-xs text-slate-500">Nothing yet.</p>
          ) : (
            <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
              {info.history.map((h) => (
                <li key={h.id} className="py-2.5 first:pt-0">
                  <p className="break-words text-sm text-slate-800">{h.summary}</p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {when(h.created_at)}
                    {h.actor_email && ` · ${h.actor_email}`}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
