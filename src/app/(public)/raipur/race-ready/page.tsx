import type { Metadata } from "next";
import { raipur } from "@/site/content/raipur";
import RaceReadyView from "@/site/views/RaceReadyView";

export const metadata: Metadata = { title: "Race Ready: After You Register" };

export default function Page() {
  return <RaceReadyView e={raipur} />;
}
