// Click-through overlay that shows the cursor buddy and the target being acted on.
"use strict";
const buddy = document.getElementById("buddy");
const label = document.getElementById("label");
const target = document.getElementById("target");
let first = true;

window.jonathan.on("buddy", (b) => {
  if (b.x !== undefined) {
    if (first) { buddy.classList.add("instant"); }
    buddy.style.transform = `translate(${b.x}px, ${b.y}px)`;
    if (first) { requestAnimationFrame(() => buddy.classList.remove("instant")); first = false; }
  }
  buddy.className = "buddy show " + (b.state || "idle");
  label.textContent = b.label || "";
  // keep the label on screen near the right edge
  const right = (b.x || 0) + 30 + Math.min(360, label.offsetWidth);
  label.style.left = right > window.innerWidth ? `${-22 - Math.min(360, label.offsetWidth)}px` : "22px";
  if (b.rect) {
    const [x, y, w, h] = b.rect;
    Object.assign(target.style, { left: x - 3 + "px", top: y - 3 + "px", width: w + 6 + "px", height: h + 6 + "px" });
    target.className = "target show " + (b.state === "waiting" ? "waiting" : "");
  } else if (b.state !== "waiting") {
    target.className = "target";
  }
});
window.jonathan.on("overlay-hide", () => {
  buddy.className = "buddy";
  target.className = "target";
  first = true;
});
