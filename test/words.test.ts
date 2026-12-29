import { describe, expect, it } from "vitest";
import { buildChart } from "@engine";
import { blocks, pieces } from "@/lib/words";

const chart = buildChart({ fullName: "Meera Raghunathan", dob: "1994-10-16", tradition: "indian" }, "2026-12-29");
const keys = (s: string) => pieces(s, chart).filter((p) => typeof p !== "string").map((p) => (p as { key: string }).key);

describe("numbers in a reply", () => {
  it("can be tapped when they are this person's own", () => {
    expect(keys("Your Mulank is 7 and your Bhagyank 4 agree.")).toEqual(["mulank", "bhagyank"]);
    expect(keys("Life Path 4 repeats it.")).toEqual(["lifePath"]);
  });
  it("are left alone when they belong to someone else or don't match", () => {
    expect(keys("Dev's Mulank is 4.")).toEqual([]);
    expect(keys("A Mulank 9 would argue.")).toEqual([]);
  });
  it("never lose any text", () => {
    const s = "Your Mulank is 7. Soul Urge wants more, and Mulank knows.";
    expect(pieces(s, chart).map((p) => (typeof p === "string" ? p : p.text)).join("")).toBe(s);
  });
});
describe("written readings", () => {
  it("become headings, paragraphs and lists", () => {
    expect(blocks("Lead **bold**.\n\n## You decide late\n\nWhy.\n- one\n- two")).toEqual([{ type: "p", text: "Lead bold." }, { type: "h", text: "You decide late" }, { type: "p", text: "Why." }, { type: "ul", items: ["one", "two"] }]);
  });
});
