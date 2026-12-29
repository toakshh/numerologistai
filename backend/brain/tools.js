// Calculations the model can request. Arguments are validated here, never trusted.

import { z } from "zod";
import { LORE, PURPOSES, bestDates, buildChart, checkDate, checkName, checkNumber, compatibility, hasLatinLetters, parseDate, toIso } from "../engine/index.js";
import { yearsText } from "./context.js";

const date = z.string().refine((s) => parseDate(s), "Use YYYY-MM-DD");
const purpose = z.enum(Object.keys(PURPOSES)).catch("other");

const TOOLS = {
  check_person: {
    description: "Chart for someone else and how the two of them fit. Needs their name (or first name) and full birth date.",
    schema: z.object({ name: z.string().min(2).max(120), dob: date, gender: z.enum(["male", "female", "unknown"]) }),
    run({ name, dob, gender }, { chart, today }) {
      if (!hasLatinLetters(name)) return { error: "Ask how the name is spelled in English letters." };
      if (dob >= today) return { error: "That birth date is in the future." };
      const c = buildChart({ fullName: name, dob, gender, tradition: chart.tradition }, today);
      return {
        name, age: c.age, mulank: c.indian.mulank.value, bhagyank: c.indian.bhagyank.value, naamank: c.indian.naamank.value,
        lifePath: c.western.lifePath.value, expression: c.western.expression.value, soulUrge: c.western.soulUrge.value,
        missing: c.indian.loShu.missing, personalYear: c.now.year,
        nature: `wants to ${LORE[c.lead[0].value].pull}; shadow: ${LORE[c.lead[0].value].shadow}; in love: ${LORE[c.lead[0].value].love}`,
        together: compatibility(chart, c),
        ...(c.age < 18 && { note: "Under 18. Nature, studies and hobbies only." }),
      };
    },
  },
  check_number: {
    description: "How a phone, house, vehicle or account number sits with this person. Pass it exactly as given.",
    schema: z.object({ kind: z.enum(["mobile", "house", "vehicle", "account", "other"]), value: z.string().min(1).max(30) }),
    run: ({ kind, value }, { chart }) => checkNumber(chart, kind, value) ?? { error: "That doesn't look complete. Ask them to check it." },
  },
  check_names: {
    description: "Chaldean number for up to 8 names or spellings (nickname, business, baby, brand) and how each sits with this person. Use it to compare spellings before suggesting one.",
    schema: z.object({ names: z.array(z.string().min(1).max(80)).min(1).max(8) }),
    run: ({ names }, { chart }) => names.map((n) => checkName(chart, n) ?? { name: n, error: "Needs English letters." }),
  },
  check_date: {
    description: "How one date suits this person for a purpose.",
    schema: z.object({ date, purpose }),
    run: (a, { chart, person }) => checkDate(chart, person, a.date, a.purpose),
  },
  find_dates: {
    description: "The best dates for a purpose within a period.",
    schema: z.object({ from: date, days: z.number().int().min(1).max(366), purpose }),
    run: (a, { chart, person }) => bestDates(chart, person, a.from, a.days, a.purpose),
  },
  years_ahead: {
    description: "Year by year outlook beyond the years already listed, or for past years.",
    schema: z.object({ from_year: z.number().int().min(1900).max(2100), count: z.number().int().min(1).max(25) }),
    run: (a, { chart, person }) => {
      const born = parseDate(person.dob).y;
      return yearsText(person, chart, Math.max(a.from_year, born + 1), a.count);
    },
  },
};

export const toolSpecs = Object.entries(TOOLS).map(([name, t]) => {
  const { $schema, ...parameters } = z.toJSONSchema(t.schema, { io: "input", unrepresentable: "any" });
  strictify(parameters);
  return { type: "function", name, description: t.description, parameters, strict: true };
});

/** Strict mode wants every property required, no extras, and no unsupported keywords. */
function strictify(node) {
  if (!node || typeof node !== "object") return;
  for (const k of ["default", "minLength", "maxLength", "minItems", "maxItems"]) delete node[k];
  if (node.type === "object") { node.required = Object.keys(node.properties); node.additionalProperties = false; }
  Object.values(node).forEach((v) => (Array.isArray(v) ? v.forEach(strictify) : strictify(v)));
}

export function runTool(name, rawArgs, ctx) {
  const tool = TOOLS[name];
  if (!tool) return { error: "Unknown tool" };
  try {
    const parsed = tool.schema.safeParse(JSON.parse(rawArgs || "{}"));
    if (!parsed.success) return { error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") };
    return tool.run(parsed.data, ctx);
  } catch (err) {
    return { error: `Could not calculate: ${err.message}` };
  }
}

export { toIso };
