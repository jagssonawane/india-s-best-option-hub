import { describe, expect, it } from "vitest";
import { TOURS } from "./tours";
import { ROUTES } from "@/lib/routes";

const paths = ROUTES.map((r) => r.path);

describe("guided tours", () => {
  it("has a tour for every page", () => {
    expect(paths.filter((p) => !TOURS[p]?.steps.length)).toEqual([]);
  });

  it("belongs to a page and links only to pages that open without parameters", () => {
    for (const [id, tour] of Object.entries(TOURS)) {
      expect(paths).toContain(id.split("?")[0]);
      for (const path of [tour.with, ...tour.steps.map((s) => s.with ?? [])].flat()) {
        expect(paths, id).toContain(path);
        expect(path, id).not.toContain(":");
        expect(path, `${id} links to itself`).not.toBe(id);
      }
      expect(tour.with.length, id).toBeGreaterThan(0);
    }
  });

  it("says what each section is for and how it helps, in a length that fits the card", () => {
    for (const [id, tour] of Object.entries(TOURS)) {
      expect(new Set(tour.steps.map((s) => s.title)).size, id).toBe(tour.steps.length);
      for (const s of tour.steps) {
        for (const line of [s.purpose, s.helps]) {
          expect(line.length, `${id}: ${s.title}`).toBeGreaterThan(10);
          expect(line.length, `${id}: ${s.title}`).toBeLessThan(330);
        }
      }
    }
  });
});
