import { getAddons, getChildRunnerCategory, getEvent, getTicketCategories } from "@/lib/catalog";
import { DEFAULT_EVENT_SLUG, getEventProfile } from "@/lib/event-profiles";
import { isOpenUnderLimit } from "@/lib/registration-halt";
import RegisterFlow from "./RegisterFlow";

/**
 * The registration form for one event. /register renders TGCG 2026 (the
 * URL already embedded on tgcg.run); /register/[event] renders any other
 * event by slug, e.g. /register/raigarh-2027 for the Raigarh site's iframe.
 */
export default async function RegisterPageContent({
  eventSlug,
  initialCategoryId,
}: {
  eventSlug?: string;
  initialCategoryId?: string;
}) {
  // Paused (src/lib/registration-halt.ts): the notice and waitlist button instead of the form, before any DB call.
  const halt = getEventProfile(eventSlug ?? DEFAULT_EVENT_SLUG).registrationHalt;
  if (halt) {
    return (
      <main className="flex items-center justify-center bg-white px-6 py-16">
        <div className="w-full max-w-xl text-center">
          <p className="text-3xl" aria-hidden="true">
            {halt.closed ? "🏁" : "⏸️"}
          </p>
          <h1 className="mt-3 text-xl font-bold text-[#111827]">{halt.title}</h1>
          <p className="mt-1 text-lg font-semibold text-[#111827]" lang="hi">
            {halt.titleHi}
          </p>
          <p className="mt-4 text-sm leading-relaxed text-[#374151]">{halt.message}</p>
          <p className="mt-3 text-sm leading-relaxed text-[#374151]" lang="hi">
            {halt.messageHi}
          </p>
          {halt.waitlistHref ? (
            <a
              href={halt.waitlistHref}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-6 inline-flex items-center justify-center rounded-lg bg-[#25D366] px-5 py-3 text-sm font-bold text-white hover:bg-[#1ebe5b]"
            >
              Join the waitlist on WhatsApp / वेटलिस्ट से जुड़ें
            </a>
          ) : halt.readyHref ? (
            // target _top: this page is also embedded (iframe) on the event sites
            <a
              href={halt.readyHref}
              target="_top"
              className="mt-6 inline-flex items-center justify-center rounded-lg bg-[#111827] px-5 py-3 text-sm font-bold text-white hover:bg-[#374151]"
            >
              Results &amp; photos / परिणाम और फ़ोटो
            </a>
          ) : null}
          <p className="mt-4 text-xs text-[#6b7280]">
            Already registered? Your ticket and BIB details are in your WhatsApp and email.
            <br />
            <span lang="hi">पहले से पंजीकृत हैं? आपका टिकट और BIB की जानकारी WhatsApp और ईमेल पर है।</span>
          </p>
        </div>
      </main>
    );
  }

  const event = await getEvent(eventSlug);

  if (!event) {
    return (
      <main className="flex items-center justify-center bg-white px-6 py-24">
        <p className="text-[#6b7280]">Registration is not open yet.</p>
      </main>
    );
  }

  const [allCategories, addons, allChildCategory] = await Promise.all([
    getTicketCategories(event.id),
    getAddons(event.id),
    getChildRunnerCategory(event.id),
  ]);

  // Open for some races only (src/lib/registration-halt.ts): the rest show "Not available", like an admin switch-off.
  const limit = getEventProfile(event.slug).registrationLimit;
  const categories = allCategories.map((c) =>
    isOpenUnderLimit(limit, c.name) ? c : { ...c, public_open: false }
  );
  const childCategory =
    allChildCategory && !isOpenUnderLimit(limit, allChildCategory.name)
      ? { ...allChildCategory, public_open: false }
      : allChildCategory;

  return (
    <main className="bg-white px-4 py-6 sm:px-8 sm:py-8">
      <div className="mx-auto max-w-5xl">
        {limit && (
          <div className="mb-6 rounded-lg border border-[#bbf7d0] bg-[#f0fdf4] px-4 py-3 text-sm leading-relaxed text-[#14532d]">
            <p className="font-bold">
              {limit.title} / <span lang="hi">{limit.titleHi}</span>
            </p>
            <p className="mt-1">{limit.message}</p>
            <p className="mt-1" lang="hi">
              {limit.messageHi}
            </p>
          </div>
        )}
        <RegisterFlow
          categories={categories}
          addons={addons}
          childCategory={childCategory}
          eventName={event.name}
          eventShortName={getEventProfile(event.slug).shortName}
          gstPercent={getEventProfile(event.slug).gstPercent}
          priceNote={getEventProfile(event.slug).priceNote}
          nonCompetitiveLabel={getEventProfile(event.slug).nonCompetitiveLabel}
          initialCategoryId={initialCategoryId}
        />
      </div>
    </main>
  );
}
