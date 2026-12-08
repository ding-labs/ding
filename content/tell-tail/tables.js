// Material wraps tables after rendering. Only add a tab stop when there
// are columns outside the viewport that a keyboard user needs to reach.
window.addEventListener("load", () => {
  const observer = new ResizeObserver(entries => {
    for (const { target } of entries) {
      const region = target.closest(".md-typeset__scrollwrap");
      if (region.scrollWidth > region.clientWidth) region.tabIndex = 0;
      else region.removeAttribute("tabindex");
    }
  });
  for (const region of document.querySelectorAll(".md-typeset__scrollwrap")) {
    observer.observe(region);
    observer.observe(region.querySelector("table"));
  }
});
