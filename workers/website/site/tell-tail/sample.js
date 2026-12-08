const example = document.querySelector(".replay");
const views = [...example.querySelectorAll("[data-view]")];
const modes = [...example.querySelectorAll("[data-mode]")];
const frame = example.querySelector(".frame");
const capture = frame.querySelector("img");
const captions = example.querySelectorAll("[data-caption-for]");
const params = new URLSearchParams(location.search);
let view = views.find(button => button.dataset.view === params.get("view")) || views[0];
let mode = modes.find(button => button.dataset.mode === params.get("mode")) || modes[0];

function showCapture() {
  const name = view.textContent.trim() + " " + mode.textContent;
  frame.href = capture.src = mode.dataset[view.dataset.view];
  frame.setAttribute("aria-label", "Open the full-size " + name + " capture");
  capture.alt = name + ". " + mode.dataset.alt;
  for (const caption of captions)
    caption.setAttribute("aria-hidden", caption.dataset.captionFor !== mode.dataset.mode);
  for (const item of [...views, ...modes])
    item.setAttribute("aria-pressed", item === view || item === mode);
}

for (const buttons of [views, modes]) {
  buttons.forEach((button, i) => {
    button.addEventListener("click", () => {
      if (buttons === views) view = button;
      else mode = button;
      showCapture();
      const url = new URL(location.href);
      url.searchParams.set("view", view.dataset.view);
      url.searchParams.set("mode", mode.dataset.mode);
      history.replaceState(history.state, "", url);
    });
    button.addEventListener("keydown", event => {
      const next = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: buttons.length - 1 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      const target = buttons[(next + buttons.length) % buttons.length];
      target.focus();
      target.click();
    });
  });
}
showCapture();
example.querySelector(".replay-heading").hidden = false;
