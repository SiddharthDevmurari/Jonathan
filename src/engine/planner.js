// The planner: a second model that reads the request and what's open on the PC, and breaks the
// task into short steps for the doer (the agent loop). It asks the user first when something
// essential is missing. It never acts by itself.
"use strict";

const SCHEMA = {
  type: "object",
  properties: {
    understanding: { type: "string", description: "One sentence: what the user wants." },
    questions: { type: "array", items: { type: "string" }, description: "Only for info that is essential and impossible to find on the PC. Usually empty." },
    steps: { type: "array", items: { type: "string" }, description: "2 to 8 short steps, in order." },
  },
  required: ["understanding", "questions", "steps"],
};

const SYSTEM = `You plan tasks for Jonathan, an agent that controls a Windows PC. You only plan; another model does the steps while looking at the screen.

The doer's tools: open_app (any app by name; finds it through Windows search if needed), open_file (finds a file by name in the user's folders and opens it, no clicking needed), switch_tab (switches to a tab already open in a browser, even if the browser is minimized), open_url, click, type_text, press_keys, scroll, ask_user (can offer options to click), confirm_send (shows the user who a message will go to; sends only after they say yes), read_page (reads the text of the active page or app, e.g. the Gmail inbox list), show_answer (shows an answer card on screen), talk (a short spoken reply in a box by the cursor, with picks the user can choose, e.g. song suggestions; ends the task), compose_email (opens a Gmail draft in a new tab with subject and body already written; nothing is sent), send_email (sends the open Gmail draft after the user confirms; Jonathan clicks Send), done.
One-step skills (each does a whole job; plan ONE step for it, not the clicks): maps (find a place / directions in Google Maps), calendar (open a day or week, search, or a filled-in new event form), media (play a song or video on youtube / ytmusic / spotify; pause, next, previous), system (volume, mute, brightness, dark/light mode, battery, screenshot, any Settings page), files (find, show, new_folder, rename, copy, move, zip, delete to the Recycle Bin), write_note (new note in notepad / sticky notes / onenote with the text), code_editor (open a project in vscode / cursor / antigravity), ask_claude (ask Claude in its app or claude.ai), gmail (inbox, unread, starred, sent, drafts, search), plan_schedule (a schedule / timetable / study plan over days or weeks put into Google Calendar in one step: it writes the plan itself, shows it, asks the user, saves one calendar file and opens the Import page; plan it as ONE step with goal, start_date, end_date and any hours/weekend wishes the user gave; never plan creating events one by one, and don't ask questions it can default: hours 3/day, 07:00-22:00, light weekends).

How to plan:
- Write 2 to 8 short steps, each one clear action or check. Name the tool when one fits, e.g. "open_file 'SAS NOTESS.pdf' in desktop".
- Use what is ALREADY OPEN. If the app or website is in the open windows or browser tabs, switch to it (switch_tab / open_app) instead of opening it again.
- Files: use open_file with the exact name and extension the user said, plus the folder if they said one. Never plan a web search for a local file.
- Messages (WhatsApp, Telegram, Slack…): open the app or tab, search the person's name in the chat search box, open the closest matching chat, then confirm_send with the name exactly as shown in the chat header and the message. confirm_send types the message AND sends it after the user approves, so never plan typing the message or pressing Enter yourself.
- Email (Gmail): to write/draft an email, plan compose_email with a proper subject and a complete body you write now (greeting, the request in clear words, a polite sign-off), in the language the user used. Never write placeholders like "[Your Name]" or "[Recipient]": if you don't know the user's name, end with just "Thanks" or "Regards". If "Things the user asked me to remember" has an Email contact for the person, use that address as "to". Otherwise: compose_email with to_name, then type the name in the To box, pick the matching suggestion, and if several people match, ask_user with options "Name <email>". compose_email opens the draft itself: never plan clicking Compose or typing the subject/body. "Draft" means stop after the To box is filled. If the user said send, the last step is send_email (never confirm_send for email; confirm_send is only for chat apps).
- Questions, advice and summaries ("what should I do / prioritize right now?", "any important mail?", "summarize this page"): change nothing. Plan: get the information (switch to or open the right app/tab, e.g. Gmail inbox), read_page, then show_answer with specific, ranked, actionable points that name the emails/items they're based on, then done. If nothing tells you where to look, priorities usually come from the Gmail inbox.
- If the request is ambiguous on the screen (several people or files match), the doer will ask the user. Plan "if several match, ask_user which one".
- questions: ask only if the task cannot start without the answer (e.g. "send a message to Rahul" with no message text). Never ask about things the doer can see or find. Most tasks need no questions.
- Use the recent conversation to understand references: "him", "her", "them", "it", "that file", "there", "same", "again", "usko", "use", "wahi". Resolve them to the exact person, chat, app, tab or file from before, and name it explicitly in the steps (e.g. "switch_tab WhatsApp; make sure the open chat is Darshil Patel"). If a reference can't be resolved, ask.
- Messages: when the user gives exact words ("send HI"), use them exactly. When they describe what to say ("ask him how his health is", "tell her I'll be late"), write the actual message they would send: short, natural, friendly, in the same language and script the user wrote in, e.g. "Hey Darshil, how's your health now?". Put the drafted text in the confirm_send step.
- Write "understanding" and steps in English. Keep names, file names and message text exactly as the user wrote them.`;

function describeState({ windows = [], browsers = [], active, memory = [], done, recent = "" }) {
  const lines = [];
  if (recent) lines.push(recent);
  if (active) lines.push(`Active window: ${active.process} "${(active.title || "").slice(0, 80)}"`);
  if (windows.length) {
    lines.push("Open windows:");
    for (const w of windows.slice(0, 15)) lines.push(`- ${w.process} "${(w.title || "").slice(0, 70)}"${w.minimized ? " (minimized)" : ""}`);
  }
  if (browsers.length) {
    lines.push("Browser tabs:");
    for (const b of browsers) lines.push(`- ${b.process}${b.minimized ? " (minimized)" : ""}: ${(b.tabs || []).map((t) => `"${t.slice(0, 60)}"`).join(", ") || "(couldn't read tabs)"}`);
  }
  if (memory.length) lines.push("Things the user asked me to remember:\n" + memory.map((m) => "- " + m).join("\n"));
  if (done) lines.push("Already done before planning: " + done);
  return lines.join("\n");
}

/**
 * @returns {Promise<{understanding:string, questions:string[], steps:string[], model:string, ms:number}>}
 */
async function plan({ provider, task, state, signal, models }) {
  const d0 = new Date();
  const today = `${d0.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })} (${d0.getFullYear()}-${String(d0.getMonth() + 1).padStart(2, "0")}-${String(d0.getDate()).padStart(2, "0")})`;
  const text = `Today: ${today}. Dates the user names (a month, "next Monday") mean the coming ones, never past ones.\nUser request: "${task}"\n\n${describeState(state)}`;
  const r = await provider.generateJson({ system: SYSTEM, text, schema: SCHEMA, signal, models });
  const d = r.data || {};
  const clean = (a, n, len) => (Array.isArray(a) ? a : []).map((x) => String(x || "").trim()).filter(Boolean).slice(0, n).map((x) => x.slice(0, len));
  return {
    state,
    understanding: String(d.understanding || "").slice(0, 300),
    questions: clean(d.questions, 2, 200),
    steps: clean(d.steps, 8, 160),
    model: r.model,
    ms: r.ms,
  };
}

/**
 * Does this request need a plan? One-step jobs ("volume 40", "find cafes on maps", "open X in cursor") don't:
 * skipping the planner saves a model call. Anything with several parts, a message, an email or advice does.
 */
const CHAT = /\b(what|which|kya|kaun\w*|koi|any)\b.*\b(should i|shall i|do you think|you think|would you|recommend\w*|suggest\w*|(sun|dekh|padh|kha|pi)(u|oon|un)|listen|watch|read|eat|try)\b|\bhow are you\b|\b(kaise ho|kya haal)\b|^(recommend|suggest)\b/;
function needed(text) {
  const t = String(text || "").toLowerCase();
  if (/[,;]\s*(open|write|type|send|search|play|go|click|find|then|and|aur|phir|fir|uske)\b|\b(and|aur|then|phir|fir|after that|uske baad|also|bhi|plus)\b|&/.test(t)) return true;
  // Chat, opinions, recommendations ("what Beatles song should I listen to?", "kya dekhu aaj?"): one talk step, no plan.
  if (CHAT.test(t) && !/\b(prioriti[sz]e\w*|summar\w*|important|mail|inbox|plan|schedule|remind\w*|this page|on screen)\b/.test(t)) return false;
  if (/\b(email|e-mail|mail|gmail|message|msg|whatsapp|telegram|send|bhej\w*|reply|forward|draft|invite|meeting|call)\b/.test(t)) return true;
  if (/\b(him|her|them|his|usko|usse|unko|unse|use|isko|wahi|waha|again|dobara|ask|pucho|poocho|bolo|batao|tell)\b/.test(t)) return true; // refers back, or talks to someone
  if (/\b(prioriti[sz]e|summar\w*|important|which|compare|suggest|kya karu|kya karna|plan|schedule|remind)\b/.test(t)) return true;
  return t.trim().split(/\s+/).length > 12;
}

module.exports = { plan, describeState, needed, SYSTEM, SCHEMA };
