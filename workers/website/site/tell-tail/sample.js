const instrument = document.querySelector(".instrument");
const turn = instrument.querySelector(".turn");
const example = instrument.querySelector(".example");
const views = instrument.querySelector(".views");
const [turnTab, ...tabs] = views.querySelectorAll("button");
views.hidden = false;
instrument.querySelector(".sample").textContent = "Interactive sample";
turnTab.addEventListener("click", () => draw(-1));
tabs.forEach((tab, index) => tab.addEventListener("click", () => draw(index)));

const steps = turn.querySelectorAll(".steps button");
for (const button of steps) {
  button.disabled = false;
  button.addEventListener("click", () => {
    for (const step of steps) {
      step.setAttribute("aria-pressed", step === button);
      document.getElementById(step.getAttribute("aria-controls")).hidden = step !== button;
    }
  });
}

// Independent illustrative datasets. Each graph can be inspected without a collector.
const durations = [44,61,81,55,51,35,40,94,110,68,65,50,90,82,101,168,140,88,62,85,48,42,90,66,78,212,240,116,135,66,56,80,104,88,60,66,138,117,90,50];
const errors = [0,0,2,0,1,0,3,0,0,0,1,2,3,8,11,18,21,29,38,35,31,26,34,25,10,9,5,4,2,0,1,0,0,0,1,0,0,2,0,0];
const events = [
  ['10:41:02', 'Starting', 'The calendar server started a new connection.'],
  ['10:41:03', 'Auth failed', 'The calendar server asked for a fresh sign-in.'],
  ['10:41:05', 'Retrying', 'The client retried the connection. No ready event had arrived yet.'],
  ['10:41:08', 'Ready', 'The same server run reported ready five seconds after the sign-in failure.']
];
const graph = document.querySelector('.graph');
const axis = document.querySelector('.axis');
const title = document.querySelector('.plots h2');
const detail = instrument.querySelector('.sample-detail');
const chart = document.querySelector('.plots');

function select(index, view) {
  for (const node of graph.children) {
    const selected = node.value === String(index);
    node.setAttribute("aria-pressed", selected);
    node.tabIndex = selected ? 0 : -1;
  }
  let label, status, number, description;
  if (view === 0) {
    const failed = index === 26;
    const slowest = durations[index] === Math.max(...durations);
    label = 'docs.search';
    status = failed ? 'Failed' : 'Succeeded';
    number = durations[index] + ' ms';
    description = slowest ? 'The slowest search also failed. Select another bar to compare calls.' : `Call ${index + 1} of 40. This search finished ${240 - durations[index]} ms faster than the failed call.`;
  } else if (view === 1) {
    label = 'calendar';
    [number, status, description] = events[index];
  } else {
    label = 'worker.log';
    const count = errors[index];
    number = count + '%';
    status = count >= 25 ? 'Above threshold' : 'Below threshold';
    description = `Second ${index + 1} had ${count} errors in 100 lines. The alert threshold in this example is 25%.`;
  }
  const warn = ['Failed','Auth failed','Above threshold'].includes(status);
  detail.innerHTML = `<div><strong>${label}</strong><span class="${warn ? 'issue' : ''}">${status}</span></div>
    <p class="number">${number}</p><p>${description}</p>`;
}

function draw(view) {
  tabs.forEach((tab,i) => tab.setAttribute('aria-pressed', view === i));
  turnTab.setAttribute("aria-pressed", view === -1);
  turn.hidden = view !== -1;
  example.hidden = !turn.hidden;
  if (!turn.hidden) return;
  const values = [durations,events,errors][view];
  const start = [26,3,18][view];
  chart.classList.toggle('events', view === 1);
  title.textContent = ['Call duration · 40 searches', 'Server events · calendar', 'Error rate · 40 seconds'][view];
  axis.innerHTML = [
    '<span>Call 01</span><span>10</span><span>20</span><span>30</span><span>40</span>',
    '<span>Connection started</span><span>6 seconds later</span>',
    '<span>0 s</span><span>10 s</span><span>20 s</span><span>30 s</span><span>40 s</span>'
  ][view];
  graph.replaceChildren();
  values.forEach((value, index) => {
    const node = document.createElement('button');
    node.value = index;
    if (view === 1) {
      node.classList.toggle('issue', index === 1);
      node.innerHTML = `<small>${value[0]}</small><i></i><span>${value[1]}</span>`;
    } else {
      const label = view === 0 ? `Call ${index+1}, ${value} ms, ${index === 26 ? 'failed' : 'succeeded'}` : `Second ${index+1}, ${value}% errors`;
      node.setAttribute('aria-label', label);
      node.classList.toggle('issue', view === 0 ? index === 26 : value >= 25);
      node.style.setProperty('--value', 100 * value / (view === 0 ? 270 : 45) + '%');
      node.innerHTML = '<i></i>';
    }
    node.addEventListener('click', () => select(index, view));
    // Use the arrow keys to inspect neighbouring samples with one Tab stop per graph.
    node.addEventListener('keydown', event => {
      if (!['ArrowLeft','ArrowRight'].includes(event.key)) return;
      event.preventDefault();
      const next = event.key === 'ArrowRight' ? node.nextElementSibling : node.previousElementSibling;
      if (next) { next.focus(); next.click(); }
    });
    graph.append(node);
  });
  select(start,view);
}
