import { redirect } from "next/navigation";

/** Special tasks moved to Expo → Support → Special tasks (10 Dec, docs/expo-page-design.md section 2.4). */
export default function KitSpecialPage() {
  redirect("/admin/expo?tab=support&view=special");
}
