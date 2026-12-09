import { isSupabaseConfigured, supabase } from "./supabaseClient";
import * as supabaseModule from "./supabaseClient";
import {
  mapRowToChairContact,
  validateChairContactInput,
  validateChairContactPatch,
  type ChairContact,
  type ChairContactInput,
  type ChairContactPatch,
  type ChairContactRow,
} from "../types/chairContacts";

function getClient() {
  const configured =
    supabaseModule.isSupabaseConfigured ?? isSupabaseConfigured;
  const client = supabaseModule.supabase ?? supabase;
  return {
    isConfigured: Boolean(configured && client),
    client,
  };
}

function normalizeContactPayload(input: ChairContactInput) {
  return {
    chair: input.chair,
    contact_name: input.contactName?.trim() || null,
    contact_email: input.contactEmail.trim().toLowerCase(),
    is_enabled: input.isEnabled ?? true,
  };
}

export async function fetchChairContacts(): Promise<ChairContact[]> {
  const { isConfigured, client } = getClient();
  if (!isConfigured || !client) {
    throw new Error(
      "Supabase is not configured. Cannot fetch chair contacts.",
    );
  }

  const { data, error } = await client
    .from("chair_contacts")
    .select("*")
    .order("chair", { ascending: true })
    .order("updated_at", { ascending: true })
    .order("id", { ascending: true });

  if (error || !data) {
    throw new Error(
      `Failed to fetch chair contacts: ${error?.message ?? "No data returned"}`,
    );
  }

  return (data as ChairContactRow[]).map(mapRowToChairContact);
}

export async function createChairContact(
  input: Omit<ChairContactInput, "id">,
): Promise<ChairContact> {
  if (!validateChairContactInput(input)) {
    throw new Error(
      "Invalid chair contact input: must provide chair (1-4) and valid email address.",
    );
  }

  const { isConfigured, client } = getClient();
  if (!isConfigured || !client) {
    throw new Error(
      "Supabase is not configured. Cannot save chair contact.",
    );
  }

  const { data, error } = await client
    .from("chair_contacts")
    .insert(normalizeContactPayload(input))
    .select()
    .single();

  if (error || !data) {
    throw new Error(
      `Failed to save chair contact: ${error?.message ?? "No data returned"}`,
    );
  }

  return mapRowToChairContact(data as ChairContactRow);
}

export async function updateChairContact(
  id: string,
  patch: ChairContactPatch,
): Promise<ChairContact> {
  if (!id || typeof id !== "string" || id.trim().length === 0) {
    throw new Error("Invalid id provided for update.");
  }

  if (!validateChairContactPatch(patch)) {
    throw new Error(
      "Invalid chair contact update patch: must provide valid fields.",
    );
  }

  const { isConfigured, client } = getClient();
  if (!isConfigured || !client) {
    throw new Error(
      "Supabase is not configured. Cannot perform update operation.",
    );
  }

  const updates: Record<string, unknown> = {};
  if (patch.chair !== undefined) updates.chair = patch.chair;
  if (patch.contactName !== undefined) {
    updates.contact_name = patch.contactName?.trim() || null;
  }
  if (patch.contactEmail !== undefined) {
    updates.contact_email = patch.contactEmail.trim().toLowerCase();
  }
  if (patch.isEnabled !== undefined) updates.is_enabled = patch.isEnabled;

  const { data, error } = await client
    .from("chair_contacts")
    .update(updates)
    .eq("id", id.trim())
    .select()
    .single();

  if (error || !data) {
    throw new Error(
      `Failed to update chair contact: ${error?.message ?? "No data returned"}`,
    );
  }

  return mapRowToChairContact(data as ChairContactRow);
}

export async function upsertChairContact(
  input: ChairContactInput,
): Promise<ChairContact> {
  if (!validateChairContactInput(input)) {
    throw new Error(
      "Invalid chair contact input: must provide chair (1-4) and valid email address.",
    );
  }

  if (input.id) {
    return updateChairContact(input.id, {
      chair: input.chair,
      contactName: input.contactName,
      contactEmail: input.contactEmail,
      isEnabled: input.isEnabled ?? true,
    });
  }

  return createChairContact(input);
}

export async function deleteChairContact(id: string): Promise<void> {
  if (!id || typeof id !== "string" || id.trim().length === 0) {
    throw new Error("Invalid id provided for deletion.");
  }

  const { isConfigured, client } = getClient();
  if (!isConfigured || !client) {
    throw new Error(
      "Supabase is not configured. Cannot perform delete operation.",
    );
  }

  const { error } = await client
    .from("chair_contacts")
    .delete()
    .eq("id", id.trim());

  if (error) {
    throw new Error(`Failed to delete chair contact: ${error.message}`);
  }
}
