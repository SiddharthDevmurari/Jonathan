// Rules for the corner button (Jonathan's logo at the bottom right). Pure, so they can be tested.
"use strict";

/** What the circle shows. s = { listening, waiting (a question or confirm card is open), busy } */
function orbState(s) {
  if (s.listening) return "listening";
  if (s.waiting) return "ask";
  if (s.busy) return "working";
  return "idle";
}

/** Does a click on the circle toggle listening? Idle: start. Listening: stop. Waiting: listen for the answer.
 *  Working: no (Esc stops a task; a click must not start a second one). */
function clickTalks(s) {
  return !!(s.listening || s.waiting || !s.busy);
}

module.exports = { orbState, clickTalks };
