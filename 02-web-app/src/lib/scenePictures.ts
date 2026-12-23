// N4 問題3 (発話表現) questions that have a scene picture in public/images/n4/<id>.webp.
// Add an id here when its picture is added; the others keep showing the written ［場面］.
const SCENE_PICTURE_IDS: ReadonlySet<string> = new Set([
  "N4-L18",
  "N4-L19",
  "N4-L20",
  "N4-L21",
  "N4-L22",
  "N4-L23",
]);

const SCENE_LINE_RE = /^［場面］(.*)$/m;

export interface ScenePicture {
  src: string;
  /** The written scene, for screen readers and for when the image fails to load. */
  alt: string;
  /** The prompt without its ［場面］ line, which the picture replaces. */
  promptWithoutScene: string;
}

/** The scene picture for a question, or null when it has none. */
export function getScenePicture(questionId: string, prompt: string): ScenePicture | null {
  const scene = SCENE_LINE_RE.exec(prompt);
  if (!scene || !SCENE_PICTURE_IDS.has(questionId)) return null;
  return {
    src: `/images/n4/${questionId}.webp`,
    alt: scene[1].trim(),
    promptWithoutScene: prompt.replace(/^［場面］.*\n?/m, ""),
  };
}
