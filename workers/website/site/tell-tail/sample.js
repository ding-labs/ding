// These are four captures from one run of the released synthetic log demo.
const moments = document.querySelector(".moments");
const frames = [...moments.querySelectorAll("button")];
const frame = document.querySelector(".frame");
const capture = frame.querySelector("img");
const caption = document.querySelector(".replay figcaption");
const observations = {
  flow: ["At 6 seconds, 83 entries per second and no errors.", "Lines are arriving at 83 per second. So far, the demo has logged no errors."],
  errors: [capture.alt, caption.textContent],
  quiet: ["At 29 seconds, zero entries per second. The last record arrived 5.6 seconds ago.", "The stream is quiet. No new lines have arrived for over five seconds. The reader is still connected."],
  resume: ["At 36 seconds, 83 entries per second and no new errors in the five-second window.", "Traffic is back. The latest five seconds are clear, and earlier timeouts are still visible below."],
};
function selectMoment(button) {
  const name = button.dataset.frame;
  const [alt, note] = observations[name];
  frame.href = capture.src = `/assets/tell-tail/terminal-${name}.png`;
  capture.alt = alt;
  caption.textContent = note;
  for (const item of frames) item.setAttribute("aria-pressed", item === button);
}
frames.forEach((button, i) => {
  button.addEventListener("click", () => selectMoment(button));
  button.addEventListener("keydown", event => {
    const next = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: frames.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const target = frames[(next + frames.length) % frames.length];
    target.focus();
    selectMoment(target);
  });
});
moments.hidden = false;
