import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DEFAULT_EVENT_SLUG, getEventProfile, isKnownEventSlug } from "@/lib/event-profiles";
import RegisterPageContent from "../RegisterPageContent";

/** This event's own title and description; the (app) layout's are TGCG 2026's, which that event keeps. */
export async function generateMetadata({ params }: PageProps<"/register/[event]">): Promise<Metadata> {
  const { event } = await params;
  if (!isKnownEventSlug(event) || event === DEFAULT_EVENT_SLUG) return {};

  const { fullName, dateTimeLine, venueShort } = getEventProfile(event);
  return {
    title: `Register | ${fullName}`,
    description: `Register for ${fullName}: ${dateTimeLine}, ${venueShort}.`,
  };
}

/** Registration form for a specific event, e.g. /register/raigarh-2027 (iframed on that event's site). */
export default async function EventRegisterPage({ params, searchParams }: PageProps<"/register/[event]">) {
  const { event } = await params;
  if (!isKnownEventSlug(event)) notFound();

  const { category } = await searchParams;
  return (
    <RegisterPageContent eventSlug={event} initialCategoryId={typeof category === "string" ? category : undefined} />
  );
}
