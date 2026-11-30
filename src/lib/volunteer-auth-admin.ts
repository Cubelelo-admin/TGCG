import "server-only";
import { createServiceClient } from "@/lib/supabase/server";

/*
 * Service-role management of volunteer PIN accounts (see src/lib/volunteer-account.ts). Supabase's
 * admin API has no lookup by email, so we page through users: the project has a few dozen at most
 * (admins + volunteers), so this is one request in practice.
 */

type Service = ReturnType<typeof createServiceClient>;

export async function findAuthUserId(service: Service, email: string): Promise<string | null> {
  const target = email.toLowerCase();
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await service.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const hit = data.users.find((u) => u.email?.toLowerCase() === target);
    if (hit) return hit.id;
    if (data.users.length < 1000) return null;
  }
  return null;
}

/** Internal emails of PIN accounts still on their admin-set PIN (shown as "first sign-in pending"). */
export async function emailsPendingPinChange(service: Service): Promise<Set<string>> {
  const pending = new Set<string>();
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await service.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    for (const u of data.users) {
      if (u.email && u.app_metadata?.pin_must_change === true) pending.add(u.email.toLowerCase());
    }
    if (data.users.length < 1000) break;
  }
  return pending;
}

/**
 * Creates the account with this PIN, or, if it already exists (a reset, or a re-add after a removal),
 * replaces its PIN. Either way the volunteer must choose their own PIN at the next sign-in.
 */
export async function setAdminPin(service: Service, email: string, pin: string): Promise<{ created: boolean }> {
  const existing = await findAuthUserId(service, email);
  if (existing) {
    const { error } = await service.auth.admin.updateUserById(existing, {
      password: pin,
      app_metadata: { pin_must_change: true },
    });
    if (error) throw error;
    return { created: false };
  }
  const { error } = await service.auth.admin.createUser({
    email,
    password: pin,
    email_confirm: true,
    app_metadata: { pin_must_change: true },
  });
  if (error) throw error;
  return { created: true };
}

/** Deletes the account so its PIN stops working (removal from the allowlist already locks them out). */
export async function deleteAccount(service: Service, email: string): Promise<void> {
  const id = await findAuthUserId(service, email);
  if (!id) return;
  const { error } = await service.auth.admin.deleteUser(id);
  if (error) throw error;
}
