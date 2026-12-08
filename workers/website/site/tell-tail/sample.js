const moments = document.querySelector(".moments");
const frames = [...moments.querySelectorAll("button")];
const frame = document.querySelector(".frame");
const capture = frame.querySelector("img");
const caption = document.querySelector(".replay figcaption");
function selectMoment(button) {
  const { src, alt, caption: note } = button.dataset;
  frame.href = capture.src = src;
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
selectMoment(frames[0]);
moments.hidden = false;
