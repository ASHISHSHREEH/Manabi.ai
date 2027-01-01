import type { AvatarColor, AvatarIcon } from "@/lib/preferences";

/** Every colour is dark enough for a white letter. */
export const AVATAR_COLORS: Record<AvatarColor, string> = {
  indigo: "bg-brand",
  sky: "bg-sky-700",
  emerald: "bg-emerald-700",
  amber: "bg-amber-700",
  rose: "bg-rose-600",
  slate: "bg-slate-600",
};

export const AVATAR_ICONS: Record<Exclude<AvatarIcon, "">, string> = {
  sakura: "🌸",
  fuji: "🗻",
  cat: "🐱",
  panda: "🐼",
  fox: "🦊",
  onigiri: "🍙",
};

interface AvatarProps {
  name: string;
  color: AvatarColor;
  icon: AvatarIcon;
  /** Size and text size. */
  className?: string;
}

/** The student's picture: a small drawing they chose, or the first letter of their name. */
export function Avatar({ name, color, icon, className = "h-9 w-9 text-sm" }: AvatarProps) {
  // Spread keeps a letter such as 𠮷 or an emoji whole.
  const letter = ([...name.trim()][0] ?? "G").toUpperCase();
  return (
    <span
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center rounded-full font-semibold text-white ${AVATAR_COLORS[color]} ${className}`}
    >
      {icon ? AVATAR_ICONS[icon] : letter}
    </span>
  );
}
