import { splitListeningPrompt } from "./quiz.ts";

/**
 * The short form of a question for the list of reviewed answers: its title and the actual
 * question, without the passage or the spoken dialogue between them.
 */
export function reviewSummary(prompt: string, audioUrl?: string | null): string {
  if (audioUrl) return splitListeningPrompt(prompt).visible;
  const parts = prompt.split("\n\n");
  if (parts.length < 2) return prompt;
  return `${parts[0].split("\n")[0]}\n${parts[parts.length - 1]}`;
}
