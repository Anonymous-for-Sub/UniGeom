const $ = (s) => document.querySelector(s);
const purple = "#a29cff",
  sand = "#d4b590",
  muted = "#b6b4c8";
const budgets = [4, 16, 64, 747];
const txt = (x, y, t, extra = "") =>
  `<text x="${x}" y="${y}" ${extra}>${t}</text>`;
const line = (x1, y1, x2, y2, color, extra = "") =>
  `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" ${extra}/>`;
const dot = (x, y, color, r = 5) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}"/>`;
const svg = (title, body) =>
  `<svg viewBox="0 0 410 285" role="img" aria-label="${title}"><title>${title}</title>${body}</svg>`;
export function initCalibration() {
  let data,
    budget = 64,
    pair = 0,
    method = "residual_mlp";
  const host = document.createElement("div");
  host.id = "calibration-evidence";
  host.hidden = true;
  host.innerHTML = `<div class="calibration-toolbar"><span>Calibration trajectories</span><div class="budget-options" role="group" aria-label="Calibration trajectories">${budgets.map((b) => `<button data-budget="${b}" aria-pressed="${b === budget}">${b}</button>`).join("")}</div><button class="text-link" id="budget-original">Paper figure</button></div>
  <div class="calibration-grid"><section><h3>Does the source representation matter?</h3><p>Both source encoders use a residual interface and the same data budget.</p><div class="chart-legend"><span style="--series:${purple}">Learned source</span><span style="--series:${sand}">Random source</span></div><div id="source-budget-chart"></div><div class="budget-readout" id="source-budget-readout" aria-live="polite"></div><p class="calibration-scope">Four-step MSE · lower is better. Intervals: conditional 95% bootstrap over 606 evaluation parents; means over three repeats.</p></section>
  <section><h3>Does the correspondence matter?</h3><p>Keep the source learned; compare correct and shuffled training pairs.</p><div class="calibration-selectors"><label>Model pair <select id="budget-pair"><option value="0">Pair 1</option><option value="1">Pair 2</option></select></label><label>Interface <select id="budget-method"><option value="residual_mlp">Residual</option><option value="paired_ridge_refit">Ridge</option></select></label></div><div id="pair-budget-chart"></div><div class="budget-readout" id="pair-budget-readout" aria-live="polite"></div><p class="calibration-scope">The dashed baseline at 1 is native-state persistence. Lower is better. Whiskers span three repeats.</p></section></div>`;
  $("#results-evidence").after(host);
  const gains = document.createElement("div");
  gains.id = "prediction-gains";
  gains.hidden = true;
  gains.innerHTML = `<div class="prediction-toolbar"><h3>One-step prediction error</h3>
    <div class="budget-options" role="group" aria-label="Prediction error units">
      <button data-unit="mse" aria-pressed="true">Raw MSE</button>
      <button data-unit="ratio_native" aria-pressed="false">× native</button>
    </div></div><div id="prediction-matrix"></div><p id="prediction-summary"></p>`;
  host.after(gains);
  let predictionUnit = "mse";
  gains.querySelectorAll("[data-unit]").forEach((button) => {
    button.onclick = () => {
      pause();
      predictionUnit = button.dataset.unit;
      renderPrediction();
    };
  });
  const pause = () => window.deck?.pause();
  host.querySelectorAll("[data-budget]").forEach(
    (b) =>
      (b.onclick = () => {
        pause();
        budget = +b.dataset.budget;
        render();
      }),
  );
  $("#budget-pair").onchange = (e) => {
    pause();
    pair = +e.target.value;
    render();
  };
  $("#budget-method").onchange = (e) => {
    pause();
    method = e.target.value;
    render();
  };
  $("#budget-original").onclick = () =>
    window.paperViews.openFigure("learned-source");
  function render() {
    if (!data) return;
    host
      .querySelectorAll("[data-budget]")
      .forEach((b) =>
        b.setAttribute("aria-pressed", +b.dataset.budget === budget),
      );
    const x = (v) => 68 + (v / 1.8) * 310,
      y = (i) => 43 + i * 53;
    let a = "";
    budgets.forEach((b, i) => {
      const l = data.source.find(
          (r) => r.budget === b && r.source === "learned_cpu",
        ),
        r = data.source.find(
          (r) => r.budget === b && r.source === "random_cpu",
        );
      a += `<g opacity="${b === budget ? 1 : 0.67}"><rect x="5" y="${y(i) - 23}" width="400" height="48" rx="7" fill="${b === budget ? "#232130" : "none"}"/>`;
      a +=
        txt(53, y(i) + 5, b, 'text-anchor="end"') +
        line(
          x(l.h4_mse),
          y(i),
          x(r.h4_mse),
          y(i),
          "#777082",
          'stroke-width="2"',
        );
      [l, r].forEach((p, j) => {
        const c = j ? sand : purple;
        a +=
          line(
            x(p.low),
            y(i) + 12,
            x(p.high),
            y(i) + 12,
            c,
            'stroke-width="2"',
          ) + dot(x(p.h4_mse), y(i), c, 5);
      });
      a +=
        txt(
          (x(l.h4_mse) + x(r.h4_mse)) / 2,
          y(i) - 9,
          `${l.random_over_learned.toFixed(1)}×`,
          'text-anchor="middle" fill="#e8e3ff"',
        ) + "</g>";
    });
    [0, 0.5, 1, 1.5].forEach((v) => {
      a +=
        line(x(v), 231, x(v), 237, muted) +
        txt(x(v), 254, v, 'text-anchor="middle"');
    });
    a +=
      line(x(0), 231, x(1.8), 231, muted) +
      txt(223, 278, "Four-step feature MSE", 'text-anchor="middle"');
    $("#source-budget-chart").innerHTML = svg(
      "Learned versus random source at four measured calibration budgets. The labels show random divided by learned error.",
      a,
    );
    const source = data.source.filter((r) => r.budget === budget),
      l = source.find((r) => r.source === "learned_cpu"),
      r = source.find((r) => r.source === "random_cpu");
    $("#source-budget-readout").innerHTML =
      `<strong>${l.random_over_learned.toFixed(2)}×</strong><span>random-to-learned error ratio at ${budget} trajectories<br><b>${l.h4_mse.toFixed(3)}</b> learned · <b>${r.h4_mse.toFixed(3)}</b> random</span>`;
    const xx = (b) => 62 + (Math.log(b / 4) / Math.log(747 / 4)) * 307,
      yy = (v) =>
        223 -
        ((Math.log(v) - Math.log(0.04)) / (Math.log(2) - Math.log(0.04))) * 180;
    let c = "";
    [0.05, 0.1, 0.5, 1, 2].forEach((v) => {
      c +=
        line(
          62,
          yy(v),
          379,
          yy(v),
          v === 1 ? "#8a869f" : "#2d2b39",
          v === 1 ? 'stroke-dasharray="3 4"' : "",
        ) + txt(51, yy(v) + 5, v, 'text-anchor="end"');
    });
    c += line(
      xx(budget),
      40,
      xx(budget),
      226,
      "#777082",
      'stroke-dasharray="2 5"',
    );
    ["paired", "shuffled_training"].forEach((k, j) => {
      const rows = data.pairs[pair]
          .filter((r) => r.method === method && r.pairing === k)
          .sort((a, b) => a.budget - b.budget),
        color = j ? sand : purple;
      c += `<polyline points="${rows.map((r) => `${xx(r.budget)},${yy(r.mean)}`).join(" ")}" fill="none" stroke="${color}" stroke-width="2.5" ${j ? 'stroke-dasharray="5 4"' : ""}/>`;
      rows.forEach((r) => {
        c +=
          line(
            xx(r.budget),
            yy(Math.min(...r.repeats)),
            xx(r.budget),
            yy(Math.max(...r.repeats)),
            color,
            'stroke-width="2"',
          ) + dot(xx(r.budget), yy(r.mean), color, r.budget === budget ? 6 : 4);
      });
    });
    budgets.forEach((b) => (c += txt(xx(b), 251, b, 'text-anchor="middle"')));
    c += txt(
      215,
      278,
      "Calibration trajectories · log scale",
      'text-anchor="middle"',
    );
    c += line(62, 224, 379, 224, muted) + line(62, 40, 62, 224, muted);
    c +=
      dot(73, 16, purple, 4) +
      txt(85, 21, "Correct pairs") +
      line(226, 16, 244, 16, sand, 'stroke-width="2" stroke-dasharray="4 3"') +
      txt(252, 21, "Shuffled pairs");
    $("#pair-budget-chart").innerHTML = svg(
      `Pair ${pair + 1}, ${method === "residual_mlp" ? "residual" : "ridge"} interface: four-step error relative to native-state persistence, logarithmic axes.`,
      c,
    );
    const pr = data.pairs[pair].find(
        (r) =>
          r.method === method && r.pairing === "paired" && r.budget === budget,
      ),
      sr = data.pairs[pair].find(
        (r) =>
          r.method === method &&
          r.pairing === "shuffled_training" &&
          r.budget === budget,
      );
    $("#pair-budget-readout").innerHTML =
      `<strong>${pr.mean.toFixed(3)}</strong><span>correct-pair error relative to persistence<br><b>${sr.mean.toFixed(3)}</b> with shuffled pairs · Pair ${pair + 1}</span>`;
  }

  function renderPrediction() {
    if (!data) return;
    const directions = [...new Set(data.prediction.map((row) => row.pair))]
      .flatMap((pair, index) => ["AB", "BA"].map((dir) => ({
        pair: index + 1,
        label: dir === "AB" ? "A → B" : "B → A",
        rows: data.prediction.filter((row) => row.pair === pair && row.direction === dir),
      })));
    const methods = [
      ["native", "Native"],
      ["residual", "Residual"],
      ["ridge", "Ridge"],
      ["persistence", "State copy"],
      ["wrong_action", "Shuffled actions"],
    ];
    const normalized = predictionUnit === "ratio_native";
    $("#prediction-matrix").innerHTML = `<table>
      <caption>${normalized ? "Error divided by the receiver’s native error (1×)." : "Mean squared error in the receiving model’s features."} Lower is better.</caption>
      <thead><tr><th scope="col">Route</th>${directions.map((d) => `<th scope="col">Pair ${d.pair}<span>${d.label}</span></th>`).join("")}</tr></thead>
      <tbody>${methods.map(([method, name]) =>
        `<tr data-method="${method}"><th scope="row">${name}</th>${directions.map((d) => {
          const row = d.rows.find((r) => r.method === method);
          return `<td>${normalized ? row.ratio_native.toFixed(2) + "×" : row.mse.toFixed(4)}</td>`;
        }).join("")}</tr>`
      ).join("")}</tbody></table>`;
    gains.querySelectorAll("[data-unit]").forEach((button) => {
      button.setAttribute("aria-pressed", button.dataset.unit === predictionUnit);
    });
    const reductions = directions.map(({ rows }) => {
      const error = (method) => rows.find((r) => r.method === method).mse;
      return 100 * (1 - error("residual") / error("ridge"));
    });
    $("#prediction-summary").innerHTML =
      `The residual interface reduces one-step error by <strong>${Math.min(...reductions).toFixed(1)}–${Math.max(...reductions).toFixed(1)}%</strong> relative to ridge across the four connections.`;
  }
  fetch("assets/data/calibration.json")
    .then((r) => {
      if (!r.ok) throw Error("Calibration data unavailable");
      return r.json();
    })
    .then((d) => {
      data = d;
      render();
      renderPrediction();
      host.dataset.ready = "true";
    })
    .catch(() => {
      gains.textContent = "Prediction data could not be loaded.";
      host.textContent =
        "Calibration data could not be loaded. Reload the page to try again.";
    });
  return {
    setView(id) {
      host.hidden = id !== "learned-source";
      gains.hidden = id !== "prediction-controls";
    },
    get data() {
      return data;
    },
  };
}
