import { redirect } from "next/navigation";

/** The support desk moved to Expo → Support (10 Dec, docs/expo-page-design.md section 2.4). */
export default function KitExceptionsPage() {
  redirect("/admin/expo?tab=support");
}
