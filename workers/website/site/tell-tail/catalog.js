// The short feature lists and guide links are available even without JavaScript.
const topics = [
  {
    short: 'AI activity',
    sections: [
      ['Watch Codex work',
        ['Current chat', 'See reported tools, outcomes and timings beside your conversation with the Codex plugin on an Apple Silicon Mac.'],
        ['All desktop activity', 'Switch from the current chat to tool results across your local chats.'],
        ['Plugin discovery', 'Filter by the providers Codex actually used, including newly reported plugins.'],
        ['Parallel calls', 'Compare timings when Codex reports several calls from the same script separately.'],
        ['Activity timeline', 'See tools, connections and desktop events together. Distinguish events from the same run from those that were just close in time.'],
        ['Search and filters', 'Search all retained pages by time, execution, client, server, plugin or outcome.'],
        ['Pause the view', 'Hold the timeline and its counts still while Tell-Tail continues collecting results.']
      ],
      ['Inspect a call',
        ['Chat lookup', 'Find a conversation by title and isolate its calls, even if another chat has the same name.'],
        ['Original request', 'See the local user message that triggered a selected call when the recorded IDs match.'],
        ['Action labels', 'Distinguish file edits, terminal polls, browser actions and web searches at a glance.'],
        ['Command and script preview', 'Reveal the submitted input on demand. Recognized commands and scripts can include up to 1,536 bytes of sensitive text.'],
        ['Nested tools', 'Look inside a script to see recorded child calls. Tell-Tail flags incomplete lists.'],
        ['Failures in a turn', 'Compare the tool result with the command’s exit code and expand an available failure excerpt.'],
        ['Copy a diagnostic summary', 'Copy the outcome and timing without including your request, command, chat title or output.']
      ]
    ],
    note: 'Live tool results need opt-in Codex tracing. Commands, requests and failure excerpts require separate local inspection and matching local history.'
  },
  {
    short: 'AI infrastructure',
    sections: [
      ['Diagnose the connection',
        ['MCP monitoring', 'Read supported Codex Desktop and Claude Desktop logs without changing your servers. macOS finds them automatically.'],
        ['Failure reasons', 'Spot reported sign-in errors, startup timeouts, missing executables and disconnects.'],
        ['Desktop events', 'Check reconnects, plugin installation, marketplace sync, browser startup and runtime checks.'],
        ['Confirmed recovery', 'Group repeated failures and open the ready event from the same server run that proves it recovered.'],
        ['Duplicate logs', 'Count a recognized Claude event once and keep references to both original log entries.'],
        ['Collection gaps', 'See skipped lines, unreadable files, backlog, rejected input and records that have expired.'],
        ['Read-only doctor', 'Check configuration, receiver health and actual receipt separately. Use JSON and required checks in scripts.']
      ],
      ['Check reliability',
        ['Tool and server breakdown', 'Compare calls by tool or transport server. Check MCP startup events even if no tool ran.'],
        ['Records behind a count', 'Open the calls that make up a total, including separate views for denied, incomplete or conflicting results.'],
        ['Failure rates', 'Inspect both the failed calls and the calls with known outcomes. Missing outcomes stay visible.'],
        ['Distinct failures', 'Count a failed call once even when the host, tool or process reported more than one reason.'],
        ['Median and p95', 'Open the actual call at each percentile and check how many eligible calls included a duration.'],
        ['Investigation highlights', 'Jump to the first failure, slowest call, a collection gap or a confirmed recovery.'],
        ['Repeatable comparisons', 'Keep filters and records fixed as you investigate. Compare event time with receipt time.']
      ],
      ['Return to past work',
        ['Local archive', 'Opt into saved history with configurable limits. Defaults are seven days and 100 MiB.'],
        ['Bookmarks', 'Reopen the same saved revision after a restart or see when it has expired.'],
        ['Resumable imports', 'Preview a file and time range. Resume an interrupted import from its last saved checkpoint.'],
        ['Workspaces', 'Filter by registered checkout or worktree and keep the branch or revision recorded at the time.'],
        ['Codex CLI sessions', 'Import a selected CLI session file to review results, interrupted turns and unfinished calls.'],
        ['Source locations', 'Follow byte offsets to the original request, completion or output marker in a selected file.'],
        ['Exporter and CLI overlap', 'Count a verified match once and inspect ambiguous imports separately.']
      ],
      ['Save an incident and manage capture',
        ['Export preview', 'Check which fields and records will go into a file before you save it.'],
        ['Offline investigation', 'Reopen the same counts, calls and recovery evidence after the collector stops and the logs are gone.'],
        ['Private exports', 'Incident files omit prompts, commands and output. Review tool names, server labels and project details before sharing.'],
        ['Persistent capture', 'Start a local collector at login on macOS. Default tracing keeps tool result metadata in memory.'],
        ['Manual replay', 'Use a local receiver or replay a normalized trace without reading your current client logs.'],
        ['Collector controls', 'Check status, upgrade, roll back, disable or uninstall. A failed upgrade restores the previous version.'],
        ['Automation', 'Read versioned JSON lines or use the local APIs for results, events, collection gaps and reliability details.']
      ]
    ],
    note: 'Passive MCP diagnostics use existing logs. Tool metrics need reported results. Saved history is off until you enable it.'
  },
  {
    short: 'Application logs',
    sections: [
      ['Choose a source',
        ['File following', 'Watch new lines or start at the beginning. Missing files are retried automatically.'],
        ['Piped output', 'Pipe output and errors from a build, worker or script directly into the monitor.'],
        ['Finished runs', 'Scan a saved file once and get final totals.'],
        ['System logs', 'Stream Apple Unified Logs or the Linux system journal and analyze saved captures.'],
        ['Multiple sources', 'Add up to 16 named files in the dashboard, each with its own parser and reporting window.'],
        ['Separate metrics', 'Switch sources without mixing counts. Pause or remove a source without changing the original file.'],
        ['File rotation', 'Follow replacements, detect truncation and check pending bytes or dropped partial records.']
      ],
      ['See what changed',
        ['Mixed formats', 'Recognize text, JSON, logfmt, syslog priorities and colored console output line by line.'],
        ['Parser settings', 'Use Python, Pino, OpenTelemetry or Serilog profiles, nested JSON fields and Docker or CRI envelopes.'],
        ['Parsing coverage', 'Check how many lines had a recognized severity and get suggestions for missed records.'],
        ['Live metrics', 'Follow records and bytes per second, severity totals and error ratios across a window you choose.'],
        ['Recent trends', 'Compare the last 30 seconds with the previous 30. Open a table of exact per-second counts.'],
        ['Freshness', 'See when the last line and last error arrived. Check for partial lines and file backlog.'],
        ['Recent errors', 'Freeze the view, review up to 20 recent error or fatal previews and filter to fatal only.']
      ],
      ['Get notified and integrate',
        ['Threshold alerts', 'Set the error percentage, minimum sample size and cooldown for an alert.'],
        ['Recovery alerts', 'Receive one recovery after enough lines arrive below the threshold. Silence cannot trigger recovery.'],
        ['Slack, Discord and HTTP', 'Choose a webhook to send aggregate counts and the source name without raw log previews.'],
        ['Terminal and browser', 'Use keyboard controls or open the embedded dashboard offline. No separate dashboard service is required.'],
        ['Text and JSON', 'Stream periodic summaries or save newline-delimited JSON for scripts.'],
        ['Prometheus and local APIs', 'Write metrics for Node Exporter or subscribe to live dashboard snapshots on your machine.'],
        ['Memory limits', 'Set a record size limit. Oversized lines count once as unknown and slow displays can skip intermediate updates.']
      ]
    ],
    note: 'Each physical line counts as a record. Unknown levels stay in the totals. Alerts measure log errors and fatal lines, separately from AI tool failures.'
  }
];

const articles = document.querySelectorAll(".topics article");
const dialog = document.querySelector(".catalog");
const selector = dialog.querySelector("select");
const body = dialog.querySelector(".catalog-body");

function showTopic(index) {
  const { sections, note } = topics[index];
  selector.value = index;
  body.innerHTML = `
    <h2 id="topic-title">${articles[index].querySelector("h3").textContent}</h2>
    <p>${note}</p>
    ${sections.map(([heading, ...items]) => `
      <section>
        <h3>${heading}</h3>
        <dl>${items.map(([term, description]) => `<div><dt>${term}</dt><dd>${description}</dd></div>`).join("")}</dl>
      </section>`).join("")}
    <a href="${topics[index].guide}">Read the guide ↗</a>`;
  dialog.scrollTop = 0;
}

if (typeof dialog.showModal === "function") {
  selector.addEventListener("change", () => showTopic(selector.selectedIndex));
  articles.forEach((article, index) => {
    const link = article.querySelector("a");
    const topic = topics[index];
    topic.guide = link.getAttribute("href");
    selector.add(new Option(topic.short, index));
    const button = document.createElement("button");
    button.setAttribute("aria-haspopup", "dialog");
    button.textContent = link.textContent;
    button.addEventListener("click", () => {
      showTopic(index);
      dialog.showModal();
    });
    link.replaceWith(button);
  });
}
