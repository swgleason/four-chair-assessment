import type { ChairNumber } from "../lib/scoring";

export interface ChairContact {
  id: string;
  chair: ChairNumber;
  contactName?: string | null;
  contactEmail: string;
  isEnabled: boolean;
  updatedAt?: string;
}

export interface ChairContactRow {
  id: string;
  chair: number;
  contact_name: string | null;
  contact_email: string;
  is_enabled: boolean;
  updated_at?: string | null;
}

export interface ChairContactInput {
  id?: string;
  chair: ChairNumber;
  contactName?: string | null;
  contactEmail: string;
  isEnabled?: boolean;
}

export type ChairContactPatch = Partial<Omit<ChairContactInput, "id">>;

export function isValidEmail(email: unknown): boolean {
  if (typeof email !== "string" || email.trim().length === 0) {
    return false;
  }
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function validateChairContactInput(
  input: Partial<ChairContactInput> | null | undefined,
): boolean {
  if (!input || typeof input !== "object") {
    return false;
  }

  if (
    input.chair !== 1 &&
    input.chair !== 2 &&
    input.chair !== 3 &&
    input.chair !== 4
  ) {
    return false;
  }

  if (!isValidEmail(input.contactEmail)) {
    return false;
  }

  if (
    input.contactName !== undefined &&
    input.contactName !== null &&
    typeof input.contactName !== "string"
  ) {
    return false;
  }

  if (
    input.id !== undefined &&
    (typeof input.id !== "string" || input.id.trim().length === 0)
  ) {
    return false;
  }

  if (
    input.isEnabled !== undefined &&
    typeof input.isEnabled !== "boolean"
  ) {
    return false;
  }

  return true;
}

export function validateChairContactPatch(
  patch: ChairContactPatch | null | undefined,
): boolean {
  if (!patch || typeof patch !== "object" || Object.keys(patch).length === 0) {
    return false;
  }

  if (
    patch.chair !== undefined &&
    patch.chair !== 1 &&
    patch.chair !== 2 &&
    patch.chair !== 3 &&
    patch.chair !== 4
  ) {
    return false;
  }

  if (patch.contactEmail !== undefined && !isValidEmail(patch.contactEmail)) {
    return false;
  }

  if (
    patch.contactName !== undefined &&
    patch.contactName !== null &&
    typeof patch.contactName !== "string"
  ) {
    return false;
  }

  if (patch.isEnabled !== undefined && typeof patch.isEnabled !== "boolean") {
    return false;
  }

  return true;
}

export function mapRowToChairContact(row: ChairContactRow): ChairContact {
  return {
    id: row.id,
    chair: row.chair as ChairNumber,
    contactName: row.contact_name ?? undefined,
    contactEmail: row.contact_email,
    isEnabled: row.is_enabled,
    ...(row.updated_at ? { updatedAt: row.updated_at } : {}),
  };
}
