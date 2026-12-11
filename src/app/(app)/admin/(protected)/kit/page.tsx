import { redirect } from "next/navigation";

/** The Kit page became Corporate (11 Dec, docs/corporate-page-design.md section 2.3). Station URLs under /admin/kit stay. */
export default function KitPage() {
  redirect("/admin/corporate");
}
