import { redirect } from "next/navigation";

/** The admin picker preview was dropped (11 Dec): pickers use the volunteer app (/v). Old links open the Floor board. */
export default function KitPickerPage() {
  redirect("/admin/kit/floor");
}
