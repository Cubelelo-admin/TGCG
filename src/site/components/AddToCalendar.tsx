import type { EventConfig } from "@/site/content/types";
import { googleCalendarUrl, SITE_URL } from "@/site/lib/event";

export default function AddToCalendar({ e, className = "" }: { e: EventConfig; className?: string }) {
  return (
    <div className={`add-cal ${className}`}>
      <span className="add-cal-label">
        <span aria-hidden="true">📅</span> {e.nextEdition ? `Add the ${e.nextEdition.edition} race to your calendar:` : "Add race day to calendar:"}
      </span>
      <a href={googleCalendarUrl(e, SITE_URL, true)} target="_blank" rel="noopener noreferrer">
        Google
      </a>
      <a href={`${e.basePath}/calendar.ics`} download={`${e.slug}-${e.nextEdition?.edition ?? e.edition}.ics`}>
        Apple / Outlook
      </a>
    </div>
  );
}
