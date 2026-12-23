import type { ScenePicture as ScenePictureData } from "@/lib/scenePictures";

/** Black-and-white 問題3 scene picture; the arrow in it marks the person who speaks. */
export function ScenePicture({ picture }: { picture: ScenePictureData | null }) {
  if (!picture) return null;
  return (
    // Static, already-optimized files: next/image would only add an optimizer round trip.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      key={picture.src}
      src={picture.src}
      alt={picture.alt}
      width={1200}
      height={900}
      className="mx-auto my-3 block h-auto w-full max-w-md rounded-lg bg-white"
    />
  );
}
