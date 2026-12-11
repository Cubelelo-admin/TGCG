import Link from "next/link";
import { loadAccess } from "@/lib/access-admin";
import UsersPanel from "./UsersPanel";
import LevelsGrid from "./LevelsGrid";

/** Configuration → Access (spec 2): the Users · N | Levels · N switch, then one view. Admins only (the page checks). */
export default async function AccessTab({ view, me }: { view: "users" | "levels"; me: string }) {
  const { users, levels } = await loadAccess();
  const seg = (on: boolean) =>
    `inline-flex h-[30px] items-center gap-1.5 rounded-6 px-3 text-[13px] ${
      on ? "bg-white font-medium text-ink shadow-card" : "text-ink-tertiary hover:text-ink"
    }`;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Access" className="inline-flex gap-0.5 rounded-8 bg-surface-tertiary p-0.5">
          <Link href="/admin/assets?tab=access" aria-current={view === "users" ? "page" : undefined} className={seg(view === "users")}>
            Users <Count n={users.length} />
          </Link>
          <Link
            href="/admin/assets?tab=access&view=levels"
            aria-current={view === "levels" ? "page" : undefined}
            className={seg(view === "levels")}
          >
            Levels <Count n={levels.length + 1} />
          </Link>
        </div>
        <span className="text-12 text-ink-tertiary">
          Only admins see this tab. Volunteers with a PIN are on{" "}
          <Link href="/admin/assets?tab=volunteers" className="text-link">
            Volunteers
          </Link>
          .
        </span>
      </div>
      {view === "levels" ? (
        <LevelsGrid levels={levels} admins={users.filter((u) => u.levelId === null).length} />
      ) : (
        <UsersPanel users={users} levels={levels} me={me} />
      )}
    </div>
  );
}

/** The grey 11 px count badge of Expo's tabs. */
function Count({ n }: { n: number }) {
  return (
    <span className="rounded-full bg-surface-tertiary px-[7px] py-px text-[11px] font-semibold tabular-nums text-ink-secondary">
      {n.toLocaleString("en-IN")}
    </span>
  );
}
