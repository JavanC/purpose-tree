// "Talk" and "Back": go to the agent a task or a card names, and return. Pure functions, so node --test covers them.
// The data names only an agent's address. Without a program the panel just focuses that agent. A program that does more
// is named in ~/.config/purpose-tree/talk.json, never in a data file, and run with no shell:
//   { "command": "/usr/bin/python3", "args": ["/path/to/talk.py"] }
//   <command> <args…> <address> [--task <id>] --topic <one line>      go to that agent
//   <command> <args…> --back                            return
export const TOPIC_MAX = 120;
const ADDRESS = /^(?:[A-Za-z0-9._-]+\/)?t[0-9a-z]+$/; // a Herdr terminal: t7, or machine/t7
export const address = (a) => (typeof a === "string" && !a.startsWith("-") && ADDRESS.test(a) ? a : "");

export const talkFile = (home) => `${home}/.config/purpose-tree/talk.json`;
// null = no file; false = a file that cannot be used
export function talkRecordOf(text) {
  if (text == null) return null;
  let r;
  try { r = JSON.parse(text); } catch { return false; }
  const args = r?.args ?? [];
  return typeof r?.command === "string" && r.command.startsWith("/") && Array.isArray(args) && args.every((a) => typeof a === "string") && { command: r.command, args };
}
export const topicOf = (id, title) => [...`${id} ${title}`.replace(/[\u0000-\u001f\u007f-\u009f\s]+/g, " ").trim()].slice(0, TOPIC_MAX).join("");
// task: only when the address came from that task's data, which can be old; the program may check it
export const talkRun = (rec, agent, topic, task = "") =>
  ({ command: rec.command, args: [...rec.args, agent, ...(task ? ["--task", task] : []), "--topic", topic] });
export const backRun = (rec) => ({ command: rec.command, args: [...rec.args, "--back"] });

// The first of these addresses that is an agent on screen now; "" = none, so no button
export const agentOf = (live, ...candidates) => candidates.find((a) => a && live.has(a)) ?? "";
// Back: an agent is in front, and it is not the one to go back to
export const showBack = (focused, live, back) => Boolean(back && focused && focused !== back && live.has(focused));
