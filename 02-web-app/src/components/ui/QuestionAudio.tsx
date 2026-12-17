/**
 * Plays a listening question's audio when the backend supplies one. Renders nothing for
 * text-only questions, so every existing question looks exactly as before.
 */
export function QuestionAudio({ src }: { src?: string | null }) {
  if (!src) return null;
  return (
    <audio
      key={src}
      controls
      preload="none"
      controlsList="nodownload"
      className="mb-3 w-full"
      src={src}
    >
      Your browser cannot play this audio.
    </audio>
  );
}
