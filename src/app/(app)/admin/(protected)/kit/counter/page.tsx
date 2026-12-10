import { redirect } from "next/navigation";

/**
 * The Expo counter was dropped: there are no pre-packed expo bags since 0030 (10 Dec, docs/expo-page-design.md
 * section 2.5). Old links land on Expo.
 */
export default function KitCounterPage() {
  redirect("/admin/expo");
}
