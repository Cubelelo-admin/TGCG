import { deskColour } from "@/lib/codes";

/** A desk in its colour (docs/short-codes-design.md §8): "Desk A · Red". Its pigeonholes (A-1…) and kit stack (A-0) share it. */
export default function DeskTag({ station, className = "" }: { station: string; className?: string }) {
  const c = deskColour(station);
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-14 font-semibold ${c.tint} ${c.text} ${className}`}>
      <span aria-hidden className={`size-2.5 rounded-full ${c.dot}`} />
      Desk {station}
      {c.name && ` · ${c.name}`}
    </span>
  );
}
