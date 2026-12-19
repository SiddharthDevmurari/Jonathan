// The only bridge between the windows and the main process. Channels are allow-listed.
"use strict";
const { contextBridge, ipcRenderer } = require("electron");

const INVOKE = new Set([
  "state", "run", "stop", "voice", "listening", "settings", "save-key", "clear-key", "resize", "hide",
  "open-logs", "forget", "confirm-answer", "confirm-resize", "disclosure-ok", "log", "local-models", "exam",
  "card-resize", "card-close", "card-copy", "bubble-resize", "bubble-close", "bubble-pick", "recorder-done", "camera-frame", "camera-ready",
]);
const EVENTS = new Set([
  "status", "step", "plan", "answer", "task", "heard", "ask", "listen", "listen-stop", "focus-input", "state", "notice",
  "buddy", "buddy-fx", "buddy-type", "buddy-type-end", "confirm", "overlay-hide", "level", "open-settings", "exam-progress",
  "pill", "card", "bubble", "bubble-hide", "bubble-corner", "recording", "record-start", "camera-start", "camera-stop",
]);

contextBridge.exposeInMainWorld("jonathan", {
  invoke: (channel, ...args) => {
    if (!INVOKE.has(channel)) throw new Error("blocked channel " + channel);
    return ipcRenderer.invoke(channel, ...args);
  },
  on: (channel, cb) => {
    if (!EVENTS.has(channel)) throw new Error("blocked channel " + channel);
    const fn = (_e, data) => cb(data);
    ipcRenderer.on(channel, fn);
    return () => ipcRenderer.removeListener(channel, fn);
  },
});
