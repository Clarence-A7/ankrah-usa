"use server";

import { z } from "zod";
import { db } from "../lib/db";
import { getSession } from "../lib/session";
import { encryptSecret } from "../lib/mailbox-crypto";

// Super-admin management of the mailboxes whose inbound email is polled (IMAP)
// into the dashboard inbox. Passwords are encrypted at rest (MAILBOX_ENC_KEY)
// and never returned to the client — `hasPassword` is the only thing the UI
// learns about them.

export interface MailboxView {
  id: string;
  address: string;
  label: string;
  imapHost: string;
  imapPort: number;
  imapUser: string;
  enabled: boolean;
  hasPassword: boolean;
  lastPolledAt: string | null;
  lastError: string | null;
  createdAt: string;
}

type MutationResult = { success: boolean; error?: string };

async function requireSuperAdmin(): Promise<
  { ok: true; userId: string } | { ok: false; error: string }
> {
  const session = await getSession();
  if (!session?.userId) return { ok: false, error: "Not authenticated." };
  if (session.role !== "super_admin") {
    return { ok: false, error: "Only a super admin can manage mailboxes." };
  }
  return { ok: true, userId: session.userId };
}

export async function listMailboxes(): Promise<MailboxView[]> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return [];
  try {
    const rows = await db.mailboxAccount.findMany({
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return rows.map((r) => ({
      id: r.id,
      address: r.address,
      label: r.label,
      imapHost: r.imapHost,
      imapPort: r.imapPort,
      imapUser: r.imapUser,
      enabled: r.enabled,
      hasPassword: !!r.imapPassEnc,
      lastPolledAt: r.lastPolledAt ? r.lastPolledAt.toISOString() : null,
      lastError: r.lastError,
      createdAt: r.createdAt.toISOString(),
    }));
  } catch (error) {
    console.error("listMailboxes failed (returning empty list):", error);
    return [];
  }
}

const MailboxInput = z.object({
  address: z.string().trim().email("Enter a valid email address.").max(191),
  label: z.string().trim().min(1, "Give the mailbox a label.").max(80),
  imapHost: z.string().trim().min(1, "IMAP host is required.").max(191),
  imapPort: z.coerce.number().int().min(1).max(65535),
  imapUser: z.string().trim().min(1, "IMAP username is required.").max(191),
  // Optional on update (blank = keep the stored password). Required on create,
  // enforced in createMailbox.
  password: z.string().max(255).optional().default(""),
  enabled: z.boolean(),
});

export type MailboxInput = z.input<typeof MailboxInput>;

export async function createMailbox(input: MailboxInput): Promise<MutationResult> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return { success: false, error: auth.error };
  const parsed = MailboxInput.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid mailbox." };
  }
  const d = parsed.data;
  if (!d.password) return { success: false, error: "A password is required to connect." };

  let imapPassEnc: string;
  try {
    imapPassEnc = encryptSecret(d.password);
  } catch (e) {
    console.error("createMailbox encrypt failed:", e);
    return { success: false, error: "Server is missing MAILBOX_ENC_KEY — cannot store the password." };
  }

  try {
    await db.mailboxAccount.create({
      data: {
        address: d.address,
        label: d.label,
        imapHost: d.imapHost,
        imapPort: d.imapPort,
        imapUser: d.imapUser,
        imapPassEnc,
        enabled: d.enabled,
      },
    });
    return { success: true };
  } catch (error: unknown) {
    if (error && typeof error === "object" && (error as { code?: string }).code === "P2002") {
      return { success: false, error: "A mailbox with that address already exists." };
    }
    console.error("createMailbox failed:", error);
    return { success: false, error: "Could not add the mailbox." };
  }
}

export async function updateMailbox(id: string, input: MailboxInput): Promise<MutationResult> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return { success: false, error: auth.error };
  if (!id) return { success: false, error: "Missing mailbox id." };
  const parsed = MailboxInput.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid mailbox." };
  }
  const d = parsed.data;

  const data: Record<string, unknown> = {
    address: d.address,
    label: d.label,
    imapHost: d.imapHost,
    imapPort: d.imapPort,
    imapUser: d.imapUser,
    enabled: d.enabled,
  };
  // Only re-encrypt when a new password was actually typed.
  if (d.password) {
    try {
      data.imapPassEnc = encryptSecret(d.password);
    } catch (e) {
      console.error("updateMailbox encrypt failed:", e);
      return { success: false, error: "Server is missing MAILBOX_ENC_KEY — cannot store the password." };
    }
  }

  try {
    await db.mailboxAccount.update({ where: { id }, data });
    return { success: true };
  } catch (error: unknown) {
    if (error && typeof error === "object" && (error as { code?: string }).code === "P2002") {
      return { success: false, error: "A mailbox with that address already exists." };
    }
    console.error("updateMailbox failed:", error);
    return { success: false, error: "Could not update the mailbox." };
  }
}

export async function toggleMailbox(id: string, enabled: boolean): Promise<MutationResult> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return { success: false, error: auth.error };
  if (!id) return { success: false, error: "Missing mailbox id." };
  try {
    await db.mailboxAccount.update({ where: { id }, data: { enabled } });
    return { success: true };
  } catch (error) {
    console.error("toggleMailbox failed:", error);
    return { success: false, error: "Could not update the mailbox." };
  }
}

export async function deleteMailbox(id: string): Promise<MutationResult> {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return { success: false, error: auth.error };
  if (!id) return { success: false, error: "Missing mailbox id." };
  try {
    await db.mailboxAccount.delete({ where: { id } });
    return { success: true };
  } catch (error) {
    console.error("deleteMailbox failed:", error);
    return { success: false, error: "Could not delete the mailbox." };
  }
}
