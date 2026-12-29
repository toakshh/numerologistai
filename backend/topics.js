// Written readings. Defaults live here; the admin console stores overrides.

import { z } from "zod";
import { collection } from "./db.js";

export const topicSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{2,40}$/),
  title: z.string().trim().min(2).max(60),
  line: z.string().trim().min(2).max(120),
  guidance: z.string().trim().min(10).max(2000),
  access: z.enum(["everyone", "members", "soon"]),
  order: z.number().int().min(0).max(999),
  enabled: z.boolean(),
}).strict();

const D = (id, order, title, line, guidance) => ({ id, order, title, line, guidance, access: "everyone", enabled: true });
export const DEFAULT_TOPICS = [
  D("complete", 0, "The complete reading", "Everything at once: who you are, what is coming, what to do", "The full consultation. Cover, in whatever order suits this person: the central tension in their numbers, how they decide and handle stress, work, money, love and family, the chapter they are in now, the years ahead including the strongest window, what is lucky for them, and what to do in the next 7 days, 30 days and 12 months."),
  D("golden-period", 1, "Your golden period", "When the years open up, and how to be ready", "They want to know when things get easier. Use the years data. Name the strongest window and the runner-up, what makes each one strong, what kind of gain it favours, what the time before it is for, and which nearby year needs care."),
  D("career", 2, "Work and career", "What suits you, what drains you, when to move", "Fields and roles that fit, employed or independent, how they lead and are led, the mistake they repeat at work, and timing for a change or a promotion. Connect it to their present job or studies if known."),
  D("money", 3, "Money", "How it comes to you and how it leaves", "Their instincts with earning, saving, lending and risk. Which way of earning suits them. Which years favour building and which favour caution. Never recommend an investment or product."),
  D("love", 4, "Love and marriage", "How you love, what you need, who fits", "How they attach, what they need and don't say, what they argue about, which numbers suit them and why, and which years favour commitment. If they are married or partnered, speak to that relationship. Never predict divorce or infidelity."),
  D("family", 5, "Family", "Your place in it, and the peace in it", "The role they play at home, what they carry for others, friction with parents, children or siblings if they mentioned any, and one conversation worth having."),
  D("study", 6, "Studies", "How you learn and what to learn next", "Learning style, subjects that fit, exam habits, concentration, and which months this year favour effort or exams."),
  D("wellbeing", 7, "Rhythm and habits", "Sleep, food, movement and rest that suit you", "Daily rhythm, rest, food traditions linked to their number, movement, colours and spaces. Traditional lifestyle ideas only. No medical claims, no conditions, no treatments."),
  D("year", 8, "The next twelve months", "Month by month, from today", "Walk through the coming year in three or four stretches, using personal months. Say what each stretch is good for, where to slow down, and the two months that matter most."),
  D("lucky", 9, "Lucky for you", "Numbers, days, colours, stones, directions", "Their lucky numbers, dates, days, colours, direction, metal and gemstone, with the reason for each and how to use it in ordinary life. Gemstones are optional and expensive, so always give a free alternative. Mention what to avoid without making it frightening."),
];

let cache = null;
export async function allTopics() {
  if (cache && cache.until > Date.now()) return cache.value;
  const saved = await collection("topics").find();
  const byId = new Map(DEFAULT_TOPICS.map((t) => [t.id, t]));
  for (const t of saved) byId.set(t.id, t);
  const value = [...byId.values()].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  cache = { value, until: Date.now() + 15_000 };
  return value;
}
export const publicTopics = async () => (await allTopics()).filter((t) => t.enabled).map(({ guidance, enabled, order, ...t }) => t);
export async function saveTopic(topic) {
  const t = topicSchema.parse(topic);
  await collection("topics").updateOne({ id: t.id }, { $set: t }, { upsert: true });
  cache = null;
  return t;
}
export const resetTopicsCache = () => { cache = null; };
