// A stand-in for the model during development and tests. It reads real numbers
// from the chart but its sentences are canned. Never available in production.

import { LORE, NUMBER_INFO } from "../engine/index.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function* stubStream({ input, ctx, kind }) {
  const last = [...input].reverse().find((m) => m.role === "user")?.content ?? "";
  const [a, b] = ctx.chart.lead;
  const [la, lb] = [LORE[a.value], LORE[b.value]];
  const chat = `Start with the part you already know. Your ${NUMBER_INFO[a.key].label} is ${a.value}, so something in you wants to ${la.pull}. Your ${NUMBER_INFO[b.key].label} is ${b.value}, and it asks you to ${lb.ask}.\n\nThat is why "${last.slice(0, 60)}" is not a small question for you. Your gift is ${la.gift}. The cost is ${la.shadow}.\n\nWhat have you already tried?`;
  const reading = `The thing I keep coming back to is how your two main numbers meet. ${a.value} wants to ${la.pull}. ${b.value} asks you to ${lb.ask}.\n\n## You work best when it is yours\n\nYour gift is ${la.gift}. You suit ${la.work}.\n\n## Money follows a pattern\n\nMoney ${la.money}. In a Personal Year ${ctx.chart.now.year}, that matters more than usual.\n\n## Try these this month\n\n- Take up ${la.habit}.\n- Keep ${la.day} for the decision you have been putting off.\n- Wear ${la.colours[0]} when you want to be heard.`;
  for (const w of (kind === "reading" ? reading : chat).match(/\S+\s*/g)) {
    if (process.env.NODE_ENV !== "test") await sleep(28);
    yield { delta: w };
  }
  yield { usage: { input: 0, cached: 0, output: 0 }, model: "stub", tools: [] };
}

export const stubMemory = ({ exchange }) => ({
  add: /\b(my|i am|i'm|mera|meri)\b/i.test(exchange.user) ? [`Said: ${exchange.user.slice(0, 120)}`] : [],
  update: [], remove: [], summary: `Last talked about: ${exchange.user.slice(0, 100)}`,
  followUp: "Did anything move since we last spoke?", asks: ["What should I do this month?", "Is this a good year to change jobs?", "What am I not seeing?"],
});
