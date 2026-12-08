import QuizApp from "@/components/QuizApp";

// No question data is bundled into the client. QuizApp pulls a content-free question
// index and per-session prompts from the backend, so the full bank (and its answers)
// is never shipped to or scrapable from the browser.
export default function HomePage() {
  return <QuizApp />;
}
