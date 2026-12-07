function enableCopy(button, source, status, success) {
  const initial = status.textContent;
  const label = button.querySelector("span");
  let timer;
  button.hidden = false;
  button.addEventListener("click", async () => {
    clearTimeout(timer);
    try {
      await navigator.clipboard.writeText(source.textContent);
      if (label) label.textContent = "Copied";
      status.textContent = success;
    } catch {
      const range = document.createRange();
      range.selectNodeContents(source);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      status.textContent = "Text selected. Use your device’s Copy command.";
    }
    timer = setTimeout(() => {
      if (label) label.textContent = "Copy commands";
      status.textContent = initial;
    }, 4500);
  });
}

enableCopy(
  document.querySelector(".copy"),
  document.querySelector("#install code"),
  document.querySelector(".instruction"),
  "Copied. Paste in your terminal and press Return to open AI Activity.",
);
enableCopy(
  document.getElementById("copy-catalog"),
  document.getElementById("catalog-source"),
  document.getElementById("catalog-copy-status"),
  "Copied.",
);

// Existing links to the plugin instructions should still reveal the steps.
function revealPlugin() {
  if (location.hash === "#use-in-codex")
    document.querySelector("#use-in-codex details").open = true;
}
revealPlugin();
window.addEventListener("hashchange", revealPlugin);
