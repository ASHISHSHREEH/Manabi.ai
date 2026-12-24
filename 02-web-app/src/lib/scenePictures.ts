// 発話表現 questions (N4 問題3, N3 問題4) that have a scene picture in public/images/<level>/<id>.webp.
// Add an id here when its picture is added; others show the written ［場面］ instead.
const SCENE_PICTURE_IDS: ReadonlySet<string> = new Set([
  "N4-L18",
  "N4-L19",
  "N4-L20",
  "N4-L21",
  "N4-L22",
  "N4-L23",
  "N4-L24",
  "N4-L69",
  "N4-L70",
  "N4-L71",
  "N4-L72",
  "N4-L73",
  "N4-L74",
  "N4-L75",
  "N4-L76",
  "N4-L77",
  "N4-L78",
  "N4-L79",
  "N4-L80",
  "N4-L81",
  "N4-L82",
  "N3-L61",
  "N3-L62",
  "N3-L63",
  "N3-L64",
  "N3-L65",
  "N3-L66",
  "N3-L67",
  "N3-L68",
  "N3-L69",
  "N3-L70",
  "N3-L71",
  "N3-L72",
  "N3-L73",
  "N3-L74",
  "N3-L75",
  "N3-L76",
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
    src: `/images/${questionId.slice(0, 2).toLowerCase()}/${questionId}.webp`,
    alt: scene[1].trim(),
    promptWithoutScene: prompt.replace(/^［場面］.*\n?/m, ""),
  };
}
