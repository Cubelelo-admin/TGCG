import { redirect } from "next/navigation";

/** Labels became its own page, /admin/labels (11 Dec). Old links keep their query (type, format, from, to). */
export default async function OldLabelsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    for (const v of Array.isArray(value) ? value : value === undefined ? [] : [value]) params.append(key, v);
  }
  const query = params.toString();
  redirect(query ? `/admin/labels?${query}` : "/admin/labels");
}
