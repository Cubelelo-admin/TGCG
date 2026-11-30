import Image from "next/image";
import { redirect } from "next/navigation";
import { getAdminSession } from "@/lib/admin-auth";
import { accountLabel, volunteerUserId } from "@/lib/volunteer-account";
import SignOutButton from "../../admin/(protected)/SignOutButton";
import SetPinForm from "./SetPinForm";

/** First sign-in, or after an admin reset: the volunteer replaces the organiser's PIN with their own. */
export default async function SetPinPage() {
  const session = await getAdminSession();
  if (!session) redirect("/v/login");
  if (!session.role) redirect("/v/denied");
  if (!volunteerUserId(session.email) || !session.mustChangePin) redirect("/v");

  return (
    <main className="flex min-h-dvh flex-col bg-dark px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(2.5rem,env(safe-area-inset-top))]">
      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col">
        <div className="flex flex-col items-center text-center text-white">
          <Image src="/app-icons/volunteer-192.png" alt="" width={72} height={72} className="h-18 w-18 rounded-12 ring-1 ring-white/20" priority />
          <h1 className="mt-4 text-24 font-semibold">Choose your PIN</h1>
          <p className="mt-1 text-14 text-white/70">
            Signed in as <span className="font-medium text-white">{accountLabel(session.email)}</span>. Pick a 6-digit PIN only you
            know; you&apos;ll use it to sign in from now on.
          </p>
        </div>
        <SetPinForm />
        <SignOutButton variant="outline" to="/v/login" className="mt-4 h-12! w-full" />
      </div>
    </main>
  );
}
