import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  mapRowToChairContact,
  validateChairContactInput,
  validateChairContactPatch,
  type ChairContactInput,
  type ChairContactRow,
} from "../types/chairContacts";
import {
  createChairContact,
  deleteChairContact,
  fetchChairContacts,
  updateChairContact,
  upsertChairContact,
} from "./chairContactsService";

let mockIsConfigured = true;
let mockFromImplementation: (table: string) => any;

vi.mock("./supabaseClient", () => ({
  get isSupabaseConfigured() {
    return mockIsConfigured;
  },
  get supabase() {
    if (!mockIsConfigured) return null;
    return {
      from: (table: string) => mockFromImplementation(table),
    };
  },
}));

describe("validateChairContactInput & mapRowToChairContact", () => {
  it("validates valid chair contact input", () => {
    const valid: ChairContactInput = {
      chair: 1,
      contactName: "Pastor John",
      contactEmail: "pastor@ocupc.com",
      isEnabled: true,
    };
    expect(validateChairContactInput(valid)).toBe(true);
  });

  it("rejects invalid chair numbers or malformed emails", () => {
    expect(
      validateChairContactInput({
        chair: 0 as any,
        contactEmail: "test@example.com",
      }),
    ).toBe(false);
    expect(
      validateChairContactInput({
        chair: 5 as any,
        contactEmail: "test@example.com",
      }),
    ).toBe(false);
    expect(
      validateChairContactInput({
        chair: 2,
        contactEmail: "not-an-email",
      }),
    ).toBe(false);
    expect(
      validateChairContactInput({
        chair: 2,
        contactEmail: "",
      }),
    ).toBe(false);
    expect(
      validateChairContactInput({
        chair: 2,
        contactEmail: "test@test.com",
        contactName: 123 as any,
      }),
    ).toBe(false);
    expect(
      validateChairContactInput({
        id: "   ",
        chair: 2,
        contactEmail: "test@test.com",
      }),
    ).toBe(false);
  });

  it("validates chair contact update patches", () => {
    expect(validateChairContactPatch({ contactEmail: "new@ocupc.com" })).toBe(
      true,
    );
    expect(validateChairContactPatch({ isEnabled: false })).toBe(true);
    expect(validateChairContactPatch({})).toBe(false);
    expect(validateChairContactPatch({ contactEmail: "bad-email" })).toBe(false);
    expect(validateChairContactPatch({ chair: 5 as any })).toBe(false);
  });

  it("maps snake_case database row cleanly to camelCase ChairContact including id", () => {
    const row: ChairContactRow = {
      id: "contact-uuid-1",
      chair: 3,
      contact_name: "Leader Sarah",
      contact_email: "sarah@ocupc.com",
      is_enabled: true,
      updated_at: "2026-11-21T00:00:00Z",
    };

    const contact = mapRowToChairContact(row);
    expect(contact).toEqual({
      id: "contact-uuid-1",
      chair: 3,
      contactName: "Leader Sarah",
      contactEmail: "sarah@ocupc.com",
      isEnabled: true,
      updatedAt: "2026-11-21T00:00:00Z",
    });
  });
});

describe("chairContactsService CRUD", () => {
  beforeEach(() => {
    mockIsConfigured = true;
    vi.clearAllMocks();
  });

  it("throws when Supabase is unconfigured", async () => {
    mockIsConfigured = false;
    await expect(fetchChairContacts()).rejects.toThrow("Supabase is not configured");
    await expect(
      createChairContact({ chair: 1, contactEmail: "leader@ocupc.com" }),
    ).rejects.toThrow("Supabase is not configured");
    await expect(
      updateChairContact("contact-1", { isEnabled: false }),
    ).rejects.toThrow("Supabase is not configured");
    await expect(
      upsertChairContact({ chair: 1, contactEmail: "leader@ocupc.com" }),
    ).rejects.toThrow("Supabase is not configured");
    await expect(deleteChairContact("contact-1")).rejects.toThrow(
      "Supabase is not configured",
    );
  });

  it("fetches and maps multiple recipient rows per chair", async () => {
    const dbRows: ChairContactRow[] = [
      {
        id: "uuid-1a",
        chair: 1,
        contact_name: "Seeker Leader A",
        contact_email: "seeker-a@ocupc.com",
        is_enabled: true,
        updated_at: "2026-11-21T00:00:00Z",
      },
      {
        id: "uuid-1b",
        chair: 1,
        contact_name: "Seeker Leader B",
        contact_email: "seeker-b@ocupc.com",
        is_enabled: true,
        updated_at: "2026-11-22T00:00:00Z",
      },
      {
        id: "uuid-2a",
        chair: 2,
        contact_name: "Believer Leader",
        contact_email: "believer@ocupc.com",
        is_enabled: false,
        updated_at: "2026-11-21T00:00:00Z",
      },
    ];

    const orderCalls: Array<[string, { ascending: boolean }]> = [];
    const orderChain: any = {
      order: (col: string, opts: { ascending: boolean }) => {
        orderCalls.push([col, opts]);
        if (orderCalls.length === 3) {
          return Promise.resolve({ data: dbRows, error: null });
        }
        return orderChain;
      },
    };

    mockFromImplementation = () => ({
      select: () => orderChain,
    });

    const result = await fetchChairContacts();
    expect(orderCalls).toEqual([
      ["chair", { ascending: true }],
      ["updated_at", { ascending: true }],
      ["id", { ascending: true }],
    ]);
    expect(result).toHaveLength(3);
    expect(result[0].id).toBe("uuid-1a");
    expect(result[1].id).toBe("uuid-1b");
    expect(result[1].chair).toBe(1);
    expect(result[2].isEnabled).toBe(false);
  });

  it("inserts a new chair contact when id is omitted", async () => {
    let insertedPayload: any = null;
    const returnedRow: ChairContactRow = {
      id: "uuid-4a",
      chair: 4,
      contact_name: "Disciple Leader",
      contact_email: "disciple@ocupc.com",
      is_enabled: true,
      updated_at: "2026-11-21T00:00:00Z",
    };

    mockFromImplementation = (table: string) => {
      expect(table).toBe("chair_contacts");
      return {
        insert: (payload: any) => {
          insertedPayload = payload;
          return {
            select: () => ({
              single: () => Promise.resolve({ data: returnedRow, error: null }),
            }),
          };
        },
      };
    };

    const saved = await upsertChairContact({
      chair: 4,
      contactName: "  Disciple Leader  ",
      contactEmail: "  DISCIPLE@OCUPC.COM  ",
      isEnabled: true,
    });

    expect(insertedPayload).toEqual({
      chair: 4,
      contact_name: "Disciple Leader",
      contact_email: "disciple@ocupc.com",
      is_enabled: true,
    });
    expect(saved.id).toBe("uuid-4a");
    expect(saved.contactEmail).toBe("disciple@ocupc.com");
  });

  it("updates an existing chair contact by id via upsertChairContact and updateChairContact", async () => {
    let updatedPayload: any = null;
    let eqArgs: any = null;
    const returnedRow: ChairContactRow = {
      id: "uuid-3a",
      chair: 3,
      contact_name: "Updated Leader",
      contact_email: "updated@ocupc.com",
      is_enabled: false,
      updated_at: "2026-12-01T00:00:00Z",
    };

    mockFromImplementation = (table: string) => {
      expect(table).toBe("chair_contacts");
      return {
        update: (payload: any) => {
          updatedPayload = payload;
          return {
            eq: (col: string, val: string) => {
              eqArgs = [col, val];
              return {
                select: () => ({
                  single: () => Promise.resolve({ data: returnedRow, error: null }),
                }),
              };
            },
          };
        },
      };
    };

    const saved = await upsertChairContact({
      id: "uuid-3a",
      chair: 3,
      contactName: "  Updated Leader  ",
      contactEmail: "  UPDATED@OCUPC.COM ",
      isEnabled: false,
    });

    expect(updatedPayload).toEqual({
      chair: 3,
      contact_name: "Updated Leader",
      contact_email: "updated@ocupc.com",
      is_enabled: false,
    });
    expect(eqArgs).toEqual(["id", "uuid-3a"]);
    expect(saved).toEqual({
      id: "uuid-3a",
      chair: 3,
      contactName: "Updated Leader",
      contactEmail: "updated@ocupc.com",
      isEnabled: false,
      updatedAt: "2026-12-01T00:00:00Z",
    });

    const patched = await updateChairContact("uuid-3a", { isEnabled: false });
    expect(updatedPayload).toEqual({ is_enabled: false });
    expect(eqArgs).toEqual(["id", "uuid-3a"]);
    expect(patched.id).toBe("uuid-3a");
  });

  it("deletes a chair contact by id and validates id", async () => {
    await expect(deleteChairContact("")).rejects.toThrow(
      "Invalid id provided for deletion.",
    );

    let eqArgs: any = null;
    mockFromImplementation = (table: string) => {
      expect(table).toBe("chair_contacts");
      return {
        delete: () => ({
          eq: (col: string, val: string) => {
            eqArgs = [col, val];
            return Promise.resolve({ error: null });
          },
        }),
      };
    };

    await deleteChairContact("uuid-2a");
    expect(eqArgs).toEqual(["id", "uuid-2a"]);
  });
});
