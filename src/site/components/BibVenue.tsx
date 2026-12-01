import Image from "next/image";
import type { EventConfig } from "@/site/content/types";

// BIB collection venue: a small photo to recognise the building, the venue name, its address and parking.
export default function BibVenue({ bib }: { bib: NonNullable<EventConfig["bibCollection"]> }) {
  return (
    <div className="bib-venue">
      {bib.image && (
        <Image src={bib.image.src} alt={bib.image.alt} width={bib.image.width} height={bib.image.height} className="bib-venue-img" />
      )}
      <div>
        <p className="text-red">
          <strong>{bib.venue}</strong>
        </p>
        {bib.address && <p className="bib-venue-address">{bib.address}</p>}
        {bib.parking && <p className="bib-venue-address">🅿️ Parking: {bib.parking}</p>}
      </div>
    </div>
  );
}
