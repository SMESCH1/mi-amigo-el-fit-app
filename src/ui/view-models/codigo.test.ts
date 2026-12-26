import { describe, expect, it } from "vitest";
import { putCachedOff } from "@/foods/off-cache";
import { testDb } from "@/test/db";
import { getBarcodePrefill } from "@/ui/view-models/codigo";

const CODE = "7791234567898";

describe("getBarcodePrefill", () => {
  it("lo que OFF tenga del producto", () => {
    const db = testDb();
    putCachedOff(db, CODE, { found: true, raw: { product_name: "Galletitas", nutriments: { "energy-kcal_100g": 420 } } });
    expect(getBarcodePrefill(db, CODE)).toEqual({ name: "Galletitas", brand: null, kcal: 420, proteinG: null, carbsG: null, fatG: null });
  });

  it("null si OFF no lo tiene o nunca se consultó", () => {
    const db = testDb();
    putCachedOff(db, CODE, { found: false });
    expect(getBarcodePrefill(db, CODE)).toBeNull();
    expect(getBarcodePrefill(db, "7790000000003")).toBeNull();
  });
});
