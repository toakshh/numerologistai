// Talk to Anka in the terminal, with the same brain the app uses.
//   npm run talk -- "Full Name" 1994-10-16 [indian|western] ["anything she should know"]
import { createInterface } from "node:readline/promises";
import { assertReady } from "../config.js";
import { buildChart, greeting, todayIn } from "../engine/index.js";
import { contextBlock, natal } from "../brain/context.js";
import { outputGate } from "../brain/guard.js";
import { streamReply } from "../brain/model.js";
import { CHAT } from "../brain/persona.js";
import { config } from "../config.js";

assertReady();
const [fullName, dob, tradition = "indian", note] = process.argv.slice(2);
if (!fullName || !dob) { console.log('Usage: npm run talk -- "Full Name" 1994-10-16 [indian|western] ["anything she should know"]'); process.exit(1); }
const today = todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone);
const person = { fullName, callName: fullName.split(" ")[0], dob, tradition, note, isSelf: true, memoryOn: true };
const chart = buildChart(person, today);
console.log(`\nAnka: ${greeting(person, chart)}\n`);

const history = [];
const rl = createInterface({ input: process.stdin, output: process.stdout });
for (;;) {
  const text = (await rl.question("You: ").catch(() => "bye")).trim();
  if (!text) continue;
  if (/^(bye|exit|quit)$/i.test(text)) break;
  process.stdout.write("\nAnka: ");
  const gate = outputGate({ numbers: natal(chart) });
  const input = [{ role: "developer", content: contextBlock({ person, chart, today, lastAt: history.length ? Date.now() : null }) }, ...history, { role: "user", content: text }];
  for await (const p of streamReply({ model: config.chatModel, backup: config.backupModel, instructions: CHAT, input, ctx: { person, chart, today }, userKey: "cli" })) if (p.delta) process.stdout.write(gate.push(p.delta));
  process.stdout.write(`${gate.end()}\n\n`);
  history.push({ role: "user", content: text }, { role: "assistant", content: gate.text });
}
rl.close();
