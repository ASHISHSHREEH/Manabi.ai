import { FuriganaText } from "@/components/ui/FuriganaText";
import { hideListeningSpoilers, splitListeningPrompt } from "@/lib/quiz";

/**
 * Prompt text for a question. When the question has audio, the spoken dialogue is
 * hidden (the student has to listen) and only offered as a transcript once
 * `revealTranscript` is true, e.g. after answering in practice or in mock review.
 * For N1/N2/N3 the topic, and the 概要理解/統合理解 question, also stay hidden until then.
 * Questions without audio render exactly as before.
 */
export function ListeningPrompt({
  prompt,
  furigana,
  audioUrl,
  revealTranscript,
  className,
}: {
  prompt: string;
  furigana?: string | null;
  audioUrl?: string | null;
  revealTranscript: boolean;
  className: string;
}) {
  if (!audioUrl) {
    return (
      <p className={className}>
        <FuriganaText text={prompt} marked={furigana} />
      </p>
    );
  }
  const { visible, transcript } = splitListeningPrompt(prompt);
  return (
    <>
      <p className={className}>
        <FuriganaText
          text={revealTranscript ? visible : hideListeningSpoilers(visible)}
          marked={furigana}
        />
      </p>
      {transcript && revealTranscript && (
        <details className="mt-3 text-sm text-slate-600">
          <summary className="cursor-pointer select-none">Show transcript</summary>
          <p className="jp-text mt-2 whitespace-pre-wrap">
            <FuriganaText text={transcript} marked={furigana} />
          </p>
        </details>
      )}
    </>
  );
}
