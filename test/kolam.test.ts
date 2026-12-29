import { describe, expect, it } from "vitest";
import { kolam, personDigits } from "@/lib/kolam";

describe("kolam", () => {
  it("is always one unbroken line at the size used for people", () => {
    for (let i = 0; i < 200; i++) expect(kolam([1, 9, i % 10, (i * 7) % 10, i], 5).loops).toBe(1);
  });
  it("is the same for the same person and different for another", () => {
    const a = personDigits({ dob: "1994-10-16", fullName: "Meera Raghunathan" }), b = personDigits({ dob: "1994-10-17", fullName: "Meera Raghunathan" });
    expect(kolam(a).paths).toEqual(kolam([...a]).paths);
    expect(kolam(a).paths).not.toEqual(kolam(b).paths);
  });
  it("passes around every dot, and only draws valid curves", () => {
    const k = kolam([3, 1, 4], 4);
    expect(k.dots).toHaveLength(16);
    expect(k.paths.join("")).not.toMatch(/NaN|undefined/);
    expect((k.paths.join("").match(/C/g) ?? []).length).toBe(4 * 16); // four arcs to every dot
  });
  it("is quick enough to draw on the spot", () => {
    const t = performance.now();
    for (let i = 0; i < 100; i++) kolam([i, 5, 5, i * 3], 5);
    expect((performance.now() - t) / 100).toBeLessThan(8);
  });
});
