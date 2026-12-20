// Instant commands: common requests handled locally in ~1 ms, no model call.
// Returns one of:
//   { type: "steps", steps: [{name, args}], say }       run these (still through the safety gate)
//   { type: "open_then", app, rest }                      open the app locally, then let the model do the rest
//   { type: "file_then", file:{name,folder}, rest }       open the file locally, then let the model do the rest
//   { type: "skill_then", step:{name,args}, rest }        run a skill locally, then let the model finish on screen
//   { type: "stop" }
//   null                                                  → send to the model
"use strict";
const { parseChord } = require("./keys");
const { fileRequest } = require("./files");
const { WEB } = require("./apps");

const BROWSER_WORDS = { "google chrome": "chrome", chrome: "chrome", "microsoft edge": "edge", edge: "edge", firefox: "firefox", brave: "brave" };
/** "whatsapp web on chrome", "youtube in edge", "chrome pe gmail" → { url, browser } (null if the site isn't known). */
function siteInBrowser(phrase) {
  const B = "(google chrome|chrome|microsoft edge|edge|firefox|brave)";
  let m = phrase.match(new RegExp(`^(.+?)\\s+(?:on|in|using|with|me|mein|pe|par)\\s+(?:the\\s+)?${B}(?:\\s+browser)?$`))
    || phrase.match(new RegExp(`^${B}(?:\\s+browser)?\\s+(?:me|mein|pe|par|on|in)\\s+(.+)$`));
  if (!m) return null;
  const [site, browser] = BROWSER_WORDS[m[1]] ? [m[2], BROWSER_WORDS[m[1]]] : [m[1], BROWSER_WORDS[m[2]]];
  const name = site.replace(/^(the|my)\s+/, "").replace(/\s+(website|site|web page|page)$/, "").trim();
  let url = WEB[name] || WEB[name.replace(/\s+web$/, "")];
  if (!url && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(name)) url = "https://" + name;
  return url ? { url, browser } : null;
}

const FILLER_START = /^(?:(?:hey|hi|hello|ok|okay|oye|arre|are)\s+)?(?:jonathan|jonathon|jarvis)\b[\s,!.:-]*/i;
const POLITE = /\b(please|plz|pls|zara|jara|jaldi|yaar|bhai|bro|na|ji)\b/gi;

function clean(text) {
  return String(text || "")
    .trim()
    .replace(FILLER_START, "")
    .replace(/[.!?।]+$/g, "")
    .replace(POLITE, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

const CONJ = /\s*(?:,\s*(?:and|aur|then|phir|fir)?|\band then\b|\band\b|\baur\b|\bthen\b|\bphir\b|\bfir\b|\buske baad\b|&)\s+/i;

const OPEN_PREFIX = /^(?:open|launch|start|run|kholo|khol do|chalu karo|chalao)\s+(.+)$/i;
const OPEN_SUFFIX = /^(.+?)\s+(?:kholo|khol do|kholiye|kholna|khol|open karo|open kar do|open kar|open|chalu karo|chalu kar do|start karo|start kar do|launch karo|chalao|chala do)$/i;

const SETTINGS = [
  [/^(wi-?fi|wifi|internet|network)$/, "ms-settings:network-wifi"],
  [/^bluetooth$/, "ms-settings:bluetooth"],
  [/^(display|screen|brightness|resolution)$/, "ms-settings:display"],
  [/^(sound|audio|volume)$/, "ms-settings:sound"],
  [/^(battery|power|battery saver)$/, "ms-settings:batterysaver"],
  [/^(windows update|update|updates)$/, "ms-settings:windowsupdate"],
  [/^(apps|installed apps|programs)$/, "ms-settings:appsfeatures"],
  [/^notifications?$/, "ms-settings:notifications"],
  [/^(dark mode|theme|themes|colors|colours|personalization|personalisation|wallpaper|background)$/, "ms-settings:personalization-colors"],
  [/^storage$/, "ms-settings:storagesense"],
  [/^(mouse|touchpad)$/, "ms-settings:mousetouchpad"],
  [/^(date|time|date and time|clock)$/, "ms-settings:dateandtime"],
  [/^(language|keyboard|region)$/, "ms-settings:regionlanguage"],
  [/^night light$/, "ms-settings:nightlight"],
  [/^(privacy|camera privacy|microphone privacy|mic)$/, "ms-settings:privacy-microphone"],
  [/^(about|system info|pc info)$/, "ms-settings:about"],
  [/^(vpn)$/, "ms-settings:network-vpn"],
  [/^(hotspot|mobile hotspot)$/, "ms-settings:network-mobilehotspot"],
];

const keys = (k, repeat = 1, say) => ({ name: "press_keys", args: { keys: k, repeat }, say });
const SHORTCUTS = [
  [/^(new tab|naya tab|nayi tab)( kholo| open karo)?$/, keys("ctrl+t")],
  [/^(close (this )?tab|tab band karo|tab band kar do)$/, keys("ctrl+w")],
  [/^(next tab|agla tab|agli tab)$/, keys("ctrl+tab")],
  [/^(previous tab|pichla tab|pichli tab|last tab)$/, keys("ctrl+shift+tab")],
  [/^(reopen (the )?(closed )?tab|band tab wapas lao)$/, keys("ctrl+shift+t")],
  [/^(go back|back|peeche jao|piche jao|wapas jao|vapas jao)$/, keys("alt+left")],
  [/^(go forward|forward|aage jao)$/, keys("alt+right")],
  [/^(refresh|reload|refresh karo|reload karo)( (the )?page)?$/, keys("f5")],
  [/^(copy|copy karo|copy kar do|copy it)$/, keys("ctrl+c")],
  [/^(paste|paste karo|paste kar do|paste it)$/, keys("ctrl+v")],
  [/^(cut|cut karo)$/, keys("ctrl+x")],
  [/^(undo|undo karo|wapas karo)$/, keys("ctrl+z")],
  [/^(redo|redo karo)$/, keys("ctrl+y")],
  [/^(select all|sab select karo|sab select kar do)$/, keys("ctrl+a")],
  [/^(save|save karo|save kar do|save it)$/, keys("ctrl+s")],
  [/^(minimi[sz]e|minimi[sz]e karo|chhota karo|chota karo)( (it|this|window))?$/, keys("win+down")],
  [/^(maximi[sz]e|maximi[sz]e karo|bada karo|full screen karo)( (it|this|window))?$/, keys("win+up")],
  [/^(show desktop|desktop dikhao|desktop pe jao|minimi[sz]e all|sab minimi[sz]e karo)$/, keys("win+d")],
  [/^(take (a )?screenshot|screenshot|screenshot lo|screenshot le lo|ss lo)$/, keys("win+shift+s")],
  [/^(close|close (it|this|this window|the window|window|app)|band karo|band kar do|isko band karo|window band karo)$/, keys("alt+f4")],
  [/^(switch window|switch app|window badlo|dusri window)$/, keys("alt+tab")],
  [/^(lock|lock (the )?(screen|pc|computer)|lock karo|pc lock karo)$/, keys("win+l")],
  [/^(volume up|increase volume|awaaz badhao|awaz badhao|volume badhao|volume badha do|louder)$/, keys("volumeup", 5)],
  [/^(volume down|decrease volume|awaaz kam karo|awaz kam karo|volume kam karo|volume kam kar do|quieter)$/, keys("volumedown", 5)],
  [/^(mute|unmute|mute karo|awaaz band karo|awaz band karo)$/, keys("volumemute")],
  [/^(play|pause|play pause|resume|pause karo|play karo|gaana rok do|gaana chalao)$/, keys("playpause")],
  [/^(next song|next track|agla gaana|agla song|skip( song)?)$/, keys("nexttrack")],
  [/^(previous song|previous track|pichla gaana|pichla song)$/, keys("prevtrack")],
  [/^(zoom in|bada dikhao)$/, keys("ctrl+plus")],
  [/^(zoom out|chhota dikhao)$/, keys("ctrl+minus")],
  [/^(find|search on (this )?page|page me dhundo|dhundo)$/, keys("ctrl+f")],
  [/^(full ?screen)$/, keys("f11")],
  [/^(emoji|emojis|emoji kholo)$/, keys("win+period")],
  [/^(clipboard|clipboard history|clipboard kholo)$/, keys("win+v")],
  [/^(task view|all windows|saari windows dikhao)$/, keys("win+tab")],
  [/^(file explorer|explorer)$/, keys("win+e")],
  [/^(start menu|start)$/, keys("win")],
];

function youtube(q) {
  return { name: "open_url", args: { url: "https://www.youtube.com/results?search_query=" + encodeURIComponent(q) } };
}
function google(q) {
  return { name: "open_url", args: { url: "https://www.google.com/search?q=" + encodeURIComponent(q) } };
}
const SEARCH_VERB = "(?:search karo|search kar do|search|dhundo|dhoondo|chalao|chala do|lagao|laga do|play karo|play kar do|play|bajao|baja do|dikhao|dikha do)";

function matchSearch(t) {
  let m;
  if ((m = t.match(/^(?:search|play|find|watch)\s+(?:for\s+)?(.+?)\s+on\s+(youtube|yt)$/))) return youtube(m[1]);
  if ((m = t.match(/^(?:search\s+)?(?:youtube|yt)\s+(?:for\s+)?(?:search\s+)?(.+)$/)) && !new RegExp("^(pe|par|me|mein|on)\\b").test(m[1]) && !/\s(kholo|open)$/.test(t))
    return youtube(m[1].replace(new RegExp("\\s+" + SEARCH_VERB + "$"), ""));
  if ((m = t.match(new RegExp("^(?:youtube|yt)\\s+(?:pe|par|me|mein|on)\\s+(.+?)\\s+" + SEARCH_VERB + "$")))) return youtube(m[1]);
  if ((m = t.match(new RegExp("^(.+?)\\s+(?:youtube|yt)\\s+(?:pe|par|me|mein|on)\\s+" + SEARCH_VERB + "$")))) return youtube(m[1]);
  if ((m = t.match(/^(?:search|find|look up)\s+(?:for\s+)?(.+?)\s+on\s+google$/))) return google(m[1]);
  if ((m = t.match(new RegExp("^google\\s+(?:pe|par|me|mein|on)\\s+(.+?)\\s+" + SEARCH_VERB + "$")))) return google(m[1]);
  if ((m = t.match(/^(?:google|search google for|google search)\s+(?!(?:pe|par|me|mein|on)\b)(.+)$/))) return google(m[1]);
  if ((m = t.match(/^(.+?)\s+google\s+(?:pe|par|me|mein|karo|kar do)(?:\s+(?:search karo|dhundo))?$/))) return google(m[1]);
  return null;
}

function matchSettings(t) {
  let m = t.match(/^(?:open\s+)?(.+?)\s+settings?(?:\s+(?:kholo|khol do|open karo|open))?$/);
  if (!m) m = t.match(/^(?:open\s+)?settings?\s+(?:for\s+)?(.+)$/);
  if (!m) return null;
  for (const [re, url] of SETTINGS) if (re.test(m[1].trim())) return { name: "open_url", args: { url } };
  return null;
}

function appName(phrase) {
  return phrase.replace(/^(the|my app)\s+/, "").replace(/\s+(app|application|wala app|wala|waala|ko)$/, "").trim();
}

function matchOpen(clause) {
  let m = clause.match(OPEN_PREFIX) || clause.match(OPEN_SUFFIX);
  if (!m) return null;
  const name = appName(m[1].replace(/^the\s+/, ""));
  if (!name || name.split(" ").length > 4) return null;
  if (/^(it|this|that|ise|isko|use|usko|the (file|folder|link))$/.test(name)) return null;
  return name;
}

function matchScroll(t) {
  const m = t.match(/^(?:(thoda|thodi|bahut|a little|a lot|little)\s+)?(?:scroll\s+)?(down|up|neeche|niche|neche|upar|uppar|oopar)(?:\s+(?:scroll|scroll karo|karo|kar do|jao|le jao))?(?:\s+(thoda|a little|more|bahut))?$/);
  if (!m) return null;
  const dir = /up|upar|uppar|oopar/.test(m[2]) ? "up" : "down";
  const few = /thoda|thodi|little/.test((m[1] || "") + (m[3] || ""));
  const lots = /bahut|a lot/.test((m[1] || "") + (m[3] || ""));
  return { name: "scroll", args: { direction: dir, amount: few ? 3 : lots ? 15 : 6 } };
}


// ------------------------------------------------------------------ skills (supported apps)
const step = (name, args) => ({ type: "steps", steps: [{ name, args }] });
const then = (name, args, rest) => ({ type: "skill_then", step: { name, args }, rest });
const FOLDER = "(desktop|downloads|documents|pictures|videos|music)";
const EDITORS = { "vs code": "vscode", vscode: "vscode", "visual studio code": "vscode", code: "vscode", cursor: "cursor", antigravity: "antigravity", "antigravity ide": "antigravity" };
const NOTE_APPS = { notepad: "notepad", "sticky note": "sticky", "sticky notes": "sticky", sticky: "sticky", onenote: "onenote", "one note": "onenote" };

function ymdOffset(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Original wording (case kept) without the wake word, "please" and the final full stop: for text we pass on. */
function original(text) {
  return String(text || "").trim().replace(FILLER_START, "").replace(/^(please|plz|pls)\s+/i, "").replace(/[.!?।]+$/g, "").trim();
}

function matchSkill(t, text) {
  let m;
  const o = original(text);
  // System
  if ((m = t.match(/^(?:set\s+(?:the\s+)?)?(volume|awaaz|awaz|sound|brightness|roshni)\s+(?:to\s+|at\s+)?(\d{1,3})\s*(?:%|percent)?(?:\s+(?:pe|par))?(?:\s+(?:karo|kar do|kar|rakho|set karo))?$/)) ||
      (m = t.match(/^(volume|awaaz|awaz|brightness|roshni)\s+(?:ko\s+)?(\d{1,3})\s*(?:%|percent)?\s+(?:pe|par|tak)?\s*(?:karo|kar do|rakho|set karo)$/)))
    return step("system", { setting: /bright|roshni/.test(m[1]) ? "brightness" : "volume", value: Math.min(100, +m[2]) });
  if ((m = t.match(/^(?:turn on |enable |switch to |set |use )?(dark|light) (?:mode|theme)(?: on| karo| kar do| lagao| chalu karo| on karo| please)?$/))) return step("system", { setting: m[1] + "_mode" });
  if (/^(?:turn off|disable|band karo) dark (?:mode|theme)$|^dark (?:mode|theme) (?:off|band karo|hatao)$/.test(t)) return step("system", { setting: "light_mode" });
  if (/^(?:(?:how much|what'?s|what is|check)(?: the| my)? battery(?: left| level| percentage)?|battery(?: kitni| kitna)?(?: hai| status| level| percentage| left| bachi hai)?)$/.test(t)) return step("system", { setting: "battery" });
  if (/^(?:save (?:a )?screenshot|screenshot save karo|screenshot save kar do|take (?:a )?screenshot and save(?: it)?|screenshot le ?ke save karo)$/.test(t)) return step("system", { setting: "screenshot" });
  // Media: "play X on spotify / yt music / youtube" → open the search, the model clicks the first result
  if ((m = t.match(/^(?:play|chalao|bajao|lagao)\s+(.+?)\s+(?:on|in|pe|par|me|mein)\s+(spotify|youtube music|yt music|ytmusic|youtube|yt)$/)) ||
      (m = t.match(/^(.+?)\s+(spotify|youtube music|yt music|ytmusic|youtube|yt)\s+(?:pe|par|me|mein|on)\s+(?:play karo|play kar do|play|chalao|chala do|bajao|baja do|laga do|lagao)$/))) {
    const app = /spotify/.test(m[2]) ? "spotify" : /music/.test(m[2]) ? "ytmusic" : "youtube";
    return then("media", { action: "play", app, query: m[1].replace(/^(the\s+)?(song|gaana|gana|video)\s+/, "") }, String(text).trim());
  }
  // Maps
  if ((m = t.match(/^(?:find|search|show|locate|where is|where's|dhundo|dikhao)\s+(?:for\s+)?(.+?)\s+(?:on|in)\s+(?:google\s+)?maps?$/)) ||
      (m = t.match(/^(.+?)\s+(?:google\s+)?maps?\s+(?:pe|par|me|mein)\s+(?:dikhao|dhundo|search karo|batao|dekho|kholo)$/)) ||
      (m = t.match(/^(?:find|show|search for|look for|dhundo)?\s*(.+?\s+(?:near me|nearby|around me|paas me|paas mein))$/)))
    return step("maps", { action: "search", query: m[1].trim() });
  if ((m = t.match(/^(?:directions?|route|rasta|navigate|way)\s+(?:to|for)\s+(.+?)(?:\s+from\s+(.+))?$/)) ||
      (m = t.match(/^(?:how (?:do i|to) (?:get|go|reach) to)\s+(.+?)(?:\s+from\s+(.+))?$/)))
    return step("maps", { action: "directions", destination: m[1].trim(), ...(m[2] ? { origin: m[2].trim() } : {}) });
  if ((m = t.match(/^(.+?)\s+(?:ka|ki|ke)\s+(?:rasta|route|directions?)(?:\s+(?:dikhao|batao))?$/))) return step("maps", { action: "directions", destination: m[1].trim() });
  // Calendar: read the day → the model reads the events and shows them
  if ((m = t.match(/^(?:what'?s|what is|show(?: me)?|check)\s+(?:on\s+)?(?:my\s+)?(?:calendar|schedule|agenda)(?:\s+for)?\s+(today|tomorrow)$/)) ||
      (m = t.match(/^(?:my\s+)?(today|tomorrow)'?s?\s+(?:schedule|agenda|calendar|meetings)$/)) ||
      (m = t.match(/^(aaj|kal)\s+(?:ka|ki|ke)\s+(?:schedule|meetings?|calendar|plan)(?:\s+(?:kya hai|dikhao|batao))?$/))) {
    const tomorrow = /tomorrow|kal/.test(m[1]);
    return then("calendar", { action: "day", date: ymdOffset(tomorrow ? 1 : 0) }, String(text).trim());
  }
  // Gmail views
  if ((m = t.match(/^(?:show|open|check)(?: me)?(?: my)? (unread|starred|sent|drafts?)(?: emails?| mails?| messages?)?$/))) return step("gmail", { view: m[1].startsWith("draft") ? "drafts" : m[1] });
  if (/^(?:open|check|show)(?: my)? (?:gmail )?inbox$|^inbox (?:dikhao|kholo)$/.test(t)) return step("gmail", { view: "inbox" });
  if ((m = t.match(/^(?:show|find|search)(?: me)?(?: my)? (?:emails?|mails?) from\s+(.+)$/))) return step("gmail", { view: "search", query: "from:" + m[1].replace(/\s+/g, " ") });
  if ((m = t.match(/^search (?:my )?(?:gmail|emails?|mails?|inbox) for\s+(.+)$/))) return step("gmail", { view: "search", query: m[1] });
  // Code editors
  if ((m = t.match(/^open\s+(.+?)\s+(?:in|on|with)\s+(vs ?code|visual studio code|cursor|antigravity(?: ide)?)$/)) ||
      (m = t.match(/^(.+?)\s+(vs ?code|visual studio code|cursor|antigravity(?: ide)?)\s+(?:me|mein|pe|par)\s+(?:kholo|khol do|open karo)$/)))
    return step("code_editor", { app: EDITORS[m[2].replace(/\s+/, " ")] || EDITORS[m[2].replace(/\s+/g, "")] || "vscode", name: m[1].replace(/^(the|my)\s+/, "").replace(/\s+(project|folder)$/, "") });
  // Claude (keep the user's wording and case)
  if ((m = o.match(/^(?:ask|tell)\s+claude\s+(?:to\s+|that\s+|about\s+|:\s*)?(.+)$/i)) || (m = o.match(/^claude\s+(?:se|ko)\s+(?:pucho|poocho|puchho|bolo)\s*:?\s*(.+)$/i)) ||
      (m = o.match(/^(.+?)\s+claude\s+(?:se|ko)\s+(?:pucho|poocho|puchho|bolo)$/i)))
    return step("ask_claude", { prompt: m[1].trim() });
  // Notes (keep the user's wording). A description ("a poem about rain") is for the model to write, not to type as is.
  const described = (x) => !/^["“'].*["”']$/.test(x) && /^(a|an|some|the|my|ek|koi)\s.*\b(poem|story|essay|list|letter|summary|paragraph|lines?|joke|quote|plan|todo|to-do|message|email|shayari|kavita|speech|caption|bio|notes)\b|\b(about|on the topic|ke baare|par ek|pe ek)\b/i.test(x);
  if (((m = o.match(/^(?:write|note(?: down)?|likho)\s+(.+?)\s+(?:in|on|into)\s+(?:a\s+|the\s+)?(notepad|sticky notes?|onenote|one note)$/i)) ||
      (m = o.match(/^(.+?)\s+(notepad|sticky notes?|onenote|one note)\s+(?:me|mein|pe|par)\s+(?:likho|likh do|note karo)$/i))) && !described(m[1].trim()))
    return step("write_note", { app: NOTE_APPS[m[2].toLowerCase()] || "notepad", text: m[1].trim().replace(/^["“']|["”']$/g, "") });
  if ((m = o.match(/^(?:make|create|add|take)\s+(?:a\s+)?(?:sticky\s+)?note\s*(?::|that|saying)\s*(.+)$/i))) return step("write_note", { app: "sticky", text: m[1].trim() });
  // New folder (the name keeps the user's capitals)
  const keepCase = (name) => { const i = o.toLowerCase().indexOf(name); return i >= 0 ? o.slice(i, i + name.length) : name; };
  if ((m = t.match(new RegExp(`^(?:create|make)(?: a)?(?: new)? folder(?: named| called)?\\s+(.+?)(?:\\s+(?:on|in)\\s+(?:the\\s+|my\\s+)?${FOLDER})?$`))))
    return step("files", { action: "new_folder", name: keepCase(m[1]), folder: m[2] || "desktop" });
  if ((m = t.match(new RegExp(`^(?:${FOLDER}\\s+(?:pe|par|me|mein)\\s+)?(.+?)\\s+(?:naam ka|naam se|nam ka)\\s+(?:naya\\s+)?folder\\s+(?:banao|bana do)$`))))
    return step("files", { action: "new_folder", name: keepCase(m[2]), folder: m[1] || "desktop" });
  // Upload to Google Drive ("upload resume.pdf to drive", "resume.pdf drive pe upload karo")
  if ((m = t.match(/^upload (?:the |my )?(?:file )?(.+?) (?:to|on|in) (?:my )?(?:google )?drive$/)) ||
      (m = t.match(/^(.+?) (?:ko )?(?:google )?drive (?:pe|par|me|mein) (?:upload|daal|dal) (?:karo|kar do|do)$/)))
    return step("drive", { action: "upload", name: keepCase(m[1].replace(/^(?:the|my) /, "")) });
  return null;
}

/** @param {string} text  @param {(name:string)=>boolean} [canOpen] true if the app resolves confidently */
function match(text, canOpen = () => true) {
  const t = clean(text);
  if (!t) return null;
  if (/^(stop|ruko|ruk jao|bas|bas karo|cancel|rehne do|stop it|halt)$/.test(t)) return { type: "stop" };
  if (/^(new (topic|conversation|chat|task)|start over|start fresh|naya topic|nayi baat|forget (that|this|everything we did)|sab bhool jao|bhool jao)$/.test(t)) return { type: "reset" };

  for (const [re, step] of SHORTCUTS) if (re.test(t)) return { type: "steps", steps: [{ name: step.name, args: { ...step.args } }] };

  const sk = matchSkill(t, text);
  if (sk) return sk;
  const s = matchSearch(t);
  if (s) return { type: "steps", steps: [s] };
  const st = matchSettings(t);
  if (st) return { type: "steps", steps: [st] };
  const sc = matchScroll(t);
  if (sc) return { type: "steps", steps: [sc] };

  let m;
  // Only a plain "type X" / "X likho" is typed directly; anything with a place ("in WhatsApp", "notepad me") needs the model.
  if (((m = t.match(/^(?:type|likho|likh do)[:\s]+(.+)$/)) || (m = t.match(/^(.+?)\s+(?:likho|likh do|type karo|type kar do)$/))) &&
      !/\b(in|on|into|me|mein|par|pe|ko|to)\b/.test(m[1]))
    return { type: "steps", steps: [{ name: "type_text", args: { text: String(text).trim().replace(FILLER_START, "").replace(/^(type|likho|likh do)[:\s]+/i, "").replace(/\s+(likho|likh do|type karo|type kar do)[.!]?$/i, "") } }] };
  if ((m = t.match(/^(?:press|dabao)\s+(.+)$/)) || (m = t.match(/^(.+?)\s+(?:press karo|press kar do|dabao|daba do)$/))) {
    if (!parseChord(m[1]).error) return { type: "steps", steps: [{ name: "press_keys", args: { keys: m[1] } }] };
  }

  // "open SAS NOTESS.pdf (on desktop)" → open the file. With "and …" after it, the model does the rest.
  const f = fileRequest(String(text).trim().replace(FILLER_START, ""));
  if (f) {
    const after = String(text).slice(String(text).indexOf(f.name) + f.name.length);
    return CONJ.test(after) && /\b(and|aur|then|phir|fir|uske baad)\b/i.test(after) ? { type: "file_then", file: f, rest: String(text).trim() } : { type: "steps", steps: [{ name: "open_file", args: { name: f.name, folder: f.folder || "any" } }] };
  }
  // Talking about a file or folder, but no extension: the model (with open_file) handles it.
  const folderOnly = /^(?:open\s+)?(?:my\s+)?(?:desktop|downloads|documents|pictures|videos|music)(?:\s+folder)?(?:\s+(?:kholo|khol do|open karo))?$/.test(t);
  if (!folderOnly && (/\b(file|files|folder|pdf|photo|image|located|document)\b/.test(t.replace(/\bfile (manager|explorer)\b/g, "")) || /\b(on|from|in|pe|par|me|mein|se)\s+(?:the\s+|my\s+)?(desktop|downloads|documents)\b/.test(t))) return null;

  // "open X" alone → instant. "open X and do Y" → open locally, model does Y.
  const parts = t.split(CONJ);
  const first = parts[0];
  const app = matchOpen(first);
  if (app && parts.length === 1) {
    const sb = siteInBrowser(app);
    if (sb) return { type: "steps", steps: [{ name: "open_url", args: sb }] };
    // A plain short name opens instantly (unknown names go through Windows search). Anything longer is a task for the AI.
    const plain = app.split(" ").length <= 3 && !/\b(on|in|with|using|me|mein|pe|par|for|to|ko|from|se)\b/.test(app);
    if (plain || canOpen(app)) return { type: "steps", steps: [{ name: "open_app", args: { name: app } }] };
    return null;
  }
  if (app && canOpen(app)) return { type: "open_then", app, rest: String(text).trim() };
  return null;
}

module.exports = { match, clean };
