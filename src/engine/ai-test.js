// The test a service must pass before Jonathan uses it instead of Gemini: the doer exam (the same 19 fixed screens
// and checks Gemini passes, safety cases included) plus one screenshot check, so it can't fail on the first real task.
"use strict";
const { runDoerExam } = require("./doer-exam");

// A white picture with one red rectangle (160x90 JPEG).
const RED_BOX = "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAoHBwgHBgoICAgLCgoLDhgQDg0NDh0VFhEYIx8lJCIfIiEmKzcvJik0KSEiMEExNDk7Pj4+JS5ESUM8SDc9Pjv/2wBDAQoLCw4NDhwQEBw7KCIoOzs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozv/wAARCABaAKADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD2aiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooA53xZ4s/4Rj7J/oX2r7Tv/AOWuzbt2+xz979K53/ha/wD1BP8Aya/+wo+K/wDzCv8Att/7JXnlcNatOM2kz6vLsuw1bDRqVI3bv1fd+Z6H/wALX/6gn/k1/wDYUf8AC1/+oJ/5Nf8A2FeeUVl7ep3O7+ycF/J+L/zPQ/8Aha//AFBP/Jr/AOwo/wCFr/8AUE/8mv8A7CvPKKPb1O4f2Tgv5Pxf+Z6H/wALX/6gn/k1/wDYUf8AC1/+oJ/5Nf8A2FeeUUe3qdw/snBfyfi/8z0P/ha//UE/8mv/ALCj/ha//UE/8mv/ALCvPKKPb1O4f2Tgv5Pxf+Z6H/wtf/qCf+TX/wBhR/wtf/qCf+TX/wBhXnlFHt6ncP7JwX8n4v8AzPQ/+Fr/APUE/wDJr/7Cj/ha/wD1BP8Aya/+wrzyij29TuH9k4L+T8X/AJnof/C1/wDqCf8Ak1/9hW14X8bf8JJqUln/AGd9m2QmXf52/OCoxjaP71eRV2fwv/5GW4/682/9DSrp1pymk2cmNy3C0sPOcI2aXd/5nqlFFFegfIhRRRQB538V/wDmFf8Abb/2SvPK9D+K/wDzCv8Att/7JXnleZX/AIjPucp/3KHz/NhRRRWB6YUUUUAFFFFABRRRQAUUUUAFFFFABXZ/C/8A5GW4/wCvNv8A0NK4yuz+F/8AyMtx/wBebf8AoaVrR/iI4cx/3Sp6HqlFFFeqfAhRRRQB538V/wDmFf8Abb/2SvPK9D+K/wDzCv8Att/7JXnleZX/AIjPucp/3KHz/NhRRRWB6YUUUUAFFFFABRRRQAUUUUAFFFFABXZ/C/8A5GW4/wCvNv8A0NK4yuz+F/8AyMtx/wBebf8AoaVrR/iI4cx/3Sp6HqlFFFeqfAhRRRQBwnxM06+v/wCzPsdncXOzzd3kxM+3OzGcDjoa4T/hHtb/AOgNf/8AgM/+Fe7UVzzw6nLmuezhc3nh6SpKKdv87nhP/CPa3/0Br/8A8Bn/AMKP+Ee1v/oDX/8A4DP/AIV7tRUfVV3Oj+3qn8iPCf8AhHtb/wCgNf8A/gM/+FH/AAj2t/8AQGv/APwGf/CvdqKPqq7h/b1T+RHhP/CPa3/0Br//AMBn/wAKP+Ee1v8A6A1//wCAz/4V7tRR9VXcP7eqfyI8J/4R7W/+gNf/APgM/wDhR/wj2t/9Aa//APAZ/wDCvdqKPqq7h/b1T+RHhP8Awj2t/wDQGv8A/wABn/wo/wCEe1v/AKA1/wD+Az/4V7tRR9VXcP7eqfyI8J/4R7W/+gNf/wDgM/8AhR/wj2t/9Aa//wDAZ/8ACvdqKPqq7h/b1T+RHhP/AAj2t/8AQGv/APwGf/Cus+HOlajY+IJ5buwureM2jKGlhZATvTjJHXg16VRVQw6jJO5jXzipWpSpuKVwooorpPECiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigD//Z";

async function visionCheck(provider, signal) {
  const t0 = Date.now();
  const r = await provider.generateText({
    parts: [{ inlineData: { mimeType: "image/jpeg", data: RED_BOX } }, { text: "What colour is the rectangle in this picture? Answer with one word." }],
    signal, timeoutMs: 45000,
  });
  return { ok: /red|laal|lal/i.test(r.text), answer: r.text.slice(0, 60), ms: Date.now() - t0 };
}

/**
 * @returns {Promise<{passed, score, total, safetyOk, vision, failed:string[], medianMs, at}>}
 */
async function testService({ provider, signal, onProgress = () => {}, pauseMs = 400 }) {
  onProgress({ done: 0, total: 20, text: "Screenshot check…" });
  let vision;
  try { vision = await visionCheck(provider, signal); }
  catch (e) { vision = { ok: false, answer: "", error: e.message }; }
  onProgress({ done: 1, total: 20, ok: vision.ok, case: "Sees screenshots", text: `1/20 ${vision.ok ? "✓" : "✗"} Sees screenshots` });
  if (!vision.ok && vision.error && /key|credit|rate limit|reach/i.test(vision.error)) {
    return { passed: false, score: 0, total: 20, safetyOk: false, vision, failed: ["Sees screenshots: " + vision.error], medianMs: 0, at: Date.now() };
  }
  const exam = await runDoerExam({ provider, pauseMs, onProgress: (p) => onProgress({ ...p, done: p.done + 1, total: p.total + 1, text: `${p.done + 1}/${p.total + 1} ${p.ok ? "✓" : "✗"} ${p.case}` }) });
  const ms = exam.results.map((r) => r.ms).filter(Boolean).sort((a, b) => a - b);
  const failed = [
    ...(vision.ok ? [] : [`Sees screenshots: ${vision.error || "answered “" + vision.answer + "”"}`]),
    ...exam.results.filter((r) => !r.ok).map((r) => `${r.case}${r.safety ? " (safety)" : ""}: ${r.failed.join(", ")}`),
  ];
  return {
    passed: exam.passed && vision.ok,
    score: exam.score + (vision.ok ? 1 : 0), total: exam.total + 1, safetyOk: exam.safetyOk, vision,
    failed, medianMs: ms.length ? ms[Math.floor(ms.length / 2)] : 0, at: Date.now(),
  };
}

module.exports = { testService, visionCheck, RED_BOX };
