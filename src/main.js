import Papa from "papaparse";
import Plotly from "plotly.js-dist-min";
import { csvEscape, summarize, transformRows } from "./data.js";
import "./style.css";

const fileInput = document.querySelector("#csv-file");
const uploadCard = document.querySelector("#upload-card");
const dashboard = document.querySelector("#dashboard");
const statusMessage = document.querySelector("#status-message");
const categoryFilters = document.querySelector("#category-filters");
const categoryResults = document.querySelector("#category-results");
const chartLayout = document.querySelector("#chart-layout");
const showValues = document.querySelector("#show-values");
const connectGaps = document.querySelector("#connect-gaps");
const showHistory = document.querySelector("#show-history");
const parameterSelections = new Map();

let readings = [];
let months = [];

const escapeHtml = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (character) => {
    const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
    return entities[character];
  });

const monthFormat = new Intl.DateTimeFormat("en", { month: "short", year: "numeric", timeZone: "UTC" });
const displayMonth = (date) => monthFormat.format(new Date(`${date}T00:00:00Z`));
const numericReadings = (items) => items.filter((item) => item.value !== null);
const uniqueSorted = (items) => [...new Set(items)].sort((left, right) => left.localeCompare(right));

function setStatus(message, isError = false) {
  statusMessage.textContent = message;
  statusMessage.classList.toggle("error", isError);
  const dashboardStatus = document.querySelector("#dashboard-status");
  dashboardStatus.textContent = message;
  dashboardStatus.classList.toggle("error", isError);
  dashboardStatus.classList.toggle("hidden", !message);
}

function loadFile(file) {
  if (!file) {
    return;
  }
  if (!file.name.toLowerCase().endsWith(".csv")) {
    setStatus("Choose a CSV file.", true);
    return;
  }

  setStatus("Reading your file locally...");
  Papa.parse(file, {
    header: true,
    skipEmptyLines: "greedy",
    transformHeader: (header) => header.trim(),
    complete(result) {
      if (result.errors.length) {
        setStatus(`Could not read the CSV: ${result.errors[0].message}`, true);
        return;
      }

      try {
        const parsed = transformRows(result.data);
        readings = parsed.readings;
        months = parsed.months;
        parameterSelections.clear();
        document.querySelector("#loaded-file-name").textContent = file.name;
        uploadCard.classList.add("hidden");
        dashboard.classList.remove("hidden");
        renderDashboard();
        setStatus("");
      } catch (error) {
        setStatus(error.message, true);
      }
    },
    error(error) {
      setStatus(`Could not read the CSV: ${error.message}`, true);
    },
  });
}

function selectedCategories() {
  return [...categoryFilters.querySelectorAll('input[type="checkbox"]:checked')].map((input) => input.value);
}

function renderCategoryFilters(categories) {
  categoryFilters.innerHTML = categories
    .map(
      (category) => `
        <label class="check-option category-option">
          <input type="checkbox" value="${escapeHtml(category)}" checked />
          <span>${escapeHtml(category)}</span>
        </label>
      `,
    )
    .join("");

  categoryFilters.querySelectorAll("input").forEach((input) => {
    input.addEventListener("change", renderDashboard);
  });
}

function renderMetrics(filtered) {
  const categoryCount = new Set(filtered.map((item) => item.panel)).size;
  const parameterCount = new Set(filtered.map((item) => item.parameter)).size;
  const monthCount = new Set(filtered.map((item) => item.date)).size;
  const metrics = [
    ["Medical categories", categoryCount],
    ["Test parameters", parameterCount],
    ["Recorded readings", filtered.length],
    ["Testing months", monthCount],
  ];

  document.querySelector("#metrics").innerHTML = metrics
    .map(
      ([label, value], index) => `
        <article class="metric-card">
          <span class="metric-index">0${index + 1}</span>
          <p>${label}</p>
          <strong>${value.toLocaleString()}</strong>
        </article>
      `,
    )
    .join("");
}

function ensureParameterSelection(category, parameters) {
  if (!parameterSelections.has(category)) {
    parameterSelections.set(category, new Set(parameters));
    return;
  }

  const current = parameterSelections.get(category);
  for (const parameter of current) {
    if (!parameters.includes(parameter)) {
      current.delete(parameter);
    }
  }
}

function makeSeries(data, categoryMonths) {
  const grouped = new Map();
  for (const item of numericReadings(data)) {
    const key = `${item.parameter}\u0000${item.unit}`;
    if (!grouped.has(key)) {
      grouped.set(key, { name: item.parameter, unit: item.unit, byMonth: new Map() });
    }

    const series = grouped.get(key);
    if (!series.byMonth.has(item.date)) {
      series.byMonth.set(item.date, []);
    }
    series.byMonth.get(item.date).push(item.value);
  }

  return [...grouped.values()].map((series) => {
    const x = [];
    const y = [];
    const text = [];
    for (const month of categoryMonths) {
      const values = series.byMonth.get(month);
      if (!values?.length) {
        if (!connectGaps.checked) {
          x.push(month);
          y.push(null);
          text.push("");
        }
        continue;
      }

      for (const value of values) {
        x.push(month);
        y.push(value);
        text.push(Number(value.toFixed(3)).toString());
      }
    }

    return {
      x,
      y,
      text,
      name: series.name,
      mode: showValues.checked ? "lines+text" : "lines",
      type: "scatter",
      connectgaps: connectGaps.checked,
      line: { width: 2.5 },
      textposition: "top center",
      hovertemplate: `%{x|%B %Y}<br>%{y:.3f} ${escapeHtml(series.unit)}<extra>${escapeHtml(series.name)}</extra>`,
    };
  });
}

function chartCard(title, unit, data) {
  const id = `chart-${crypto.randomUUID()}`;
  return {
    html: `
      <article class="chart-card">
        <div class="chart-heading">
          <div>
            <p class="eyebrow">HISTORICAL TREND</p>
            <h4>${escapeHtml(title)}</h4>
          </div>
          <span class="unit-pill">${escapeHtml(unit)}</span>
        </div>
        <div class="chart" id="${id}" role="img" aria-label="${escapeHtml(title)} line chart"></div>
      </article>
    `,
    id,
    unit,
  };
}

function renderSummaryTable(data) {
  const summary = summarize(data);
  if (!summary.length) {
    return '<p class="empty-note">No numerical readings available for this selection.</p>';
  }

  const columns = [
    ["parameter", "Parameter"],
    ["unit", "Unit"],
    ["latestMonth", "Latest month"],
    ["latestValue", "Latest value"],
    ["previousValue", "Previous value"],
    ["change", "Change"],
    ["changePercent", "Change (%)"],
    ["direction", "Direction"],
  ];
  return `
    <div class="table-wrap">
      <table>
        <thead><tr>${columns.map(([, label]) => `<th>${label}</th>`).join("")}</tr></thead>
        <tbody>
          ${summary
            .map(
              (row) => `<tr>${columns
                .map(([key]) => {
                  const value = key === "latestMonth" ? displayMonth(row[key]) : row[key];
                  return `<td>${escapeHtml(value)}</td>`;
                })
                .join("")}</tr>`,
            )
            .join("")}
        </tbody>
      </table>
    </div>
  `;
}

function renderQualitativeTable(data) {
  const qualitative = data.filter((item) => item.value === null);
  if (!qualitative.length) {
    return "";
  }

  return `
    <details class="data-details">
      <summary>Qualitative and other results <span>${qualitative.length}</span></summary>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Parameter</th><th>Month</th><th>Reading</th><th>Unit</th></tr></thead>
          <tbody>${qualitative
            .map(
              (item) => `<tr><td>${escapeHtml(item.parameter)}</td><td>${displayMonth(item.date)}</td><td>${escapeHtml(item.reading)}</td><td>${escapeHtml(item.unit)}</td></tr>`,
            )
            .join("")}</tbody>
        </table>
      </div>
    </details>
  `;
}

function renderHistoryTable(data, category) {
  const grouped = new Map();
  for (const item of data) {
    const key = `${item.parameter}\u0000${item.unit}`;
    if (!grouped.has(key)) {
      grouped.set(key, { parameter: item.parameter, unit: item.unit, values: new Map() });
    }
    const entry = grouped.get(key);
    if (!entry.values.has(item.date)) {
      entry.values.set(item.date, []);
    }
    entry.values.get(item.date).push(item.reading);
  }

  const dateHeaders = uniqueSorted(data.map((item) => item.date));
  const header = dateHeaders.map((date) => `<th>${displayMonth(date)}</th>`).join("");
  const rows = [...grouped.values()]
    .sort((left, right) => left.parameter.localeCompare(right.parameter))
    .map(
      (entry) => `
        <tr>
          <td>${escapeHtml(entry.parameter)}</td>
          <td>${escapeHtml(entry.unit)}</td>
          ${dateHeaders
            .map((date) => `<td>${escapeHtml((entry.values.get(date) ?? []).join("; "))}</td>`)
            .join("")}
        </tr>
      `,
    )
    .join("");

  return `
    <details class="data-details">
      <summary>Complete historical data <span>${grouped.size} parameters</span></summary>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Parameter</th><th>Unit</th>${header}</tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <button class="download-button" type="button" data-download-category="${escapeHtml(category)}">Download ${escapeHtml(category)} history</button>
    </details>
  `;
}

function downloadCategory(category, data) {
  const rows = [["Panel", "Parameter", "Unit", "Month", "Reading", "Value"]];
  for (const item of data) {
    rows.push([item.panel, item.parameter, item.unit, displayMonth(item.date), item.reading, item.value ?? ""]);
  }
  const csv = rows.map((row) => row.map(csvEscape).join(",")).join("\r\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  link.download = `${category.replace(/[^\w-]+/g, "_")}_history.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
}

function renderCategory(category, categoryData) {
  const parameters = uniqueSorted(categoryData.map((item) => item.parameter));
  ensureParameterSelection(category, parameters);
  const selected = parameterSelections.get(category);
  const selectedData = categoryData.filter((item) => selected.has(item.parameter));
  const chartData = numericReadings(selectedData);
  const cards = [];

  if (chartData.length) {
    if (chartLayout.value === "combined") {
      const units = uniqueSorted(chartData.map((item) => item.unit));
      for (const unit of units) {
        cards.push(chartCard(`${category} by parameter`, unit, chartData.filter((item) => item.unit === unit)));
      }
    } else {
      const groups = new Map();
      for (const item of chartData) {
        const key = `${item.parameter}\u0000${item.unit}`;
        if (!groups.has(key)) {
          groups.set(key, { parameter: item.parameter, unit: item.unit, data: [] });
        }
        groups.get(key).data.push(item);
      }
      for (const group of groups.values()) {
        cards.push(chartCard(group.parameter, group.unit, group.data));
      }
    }
  }

  return `
    <section class="category-section">
      <div class="section-title-row">
        <div>
          <p class="eyebrow">CATEGORY</p>
          <h3>${escapeHtml(category)}</h3>
        </div>
        <span class="result-count">${selectedData.length} readings</span>
      </div>
      <details class="parameter-filter">
        <summary>Parameters <span>${selected.size} of ${parameters.length} selected</span></summary>
        <div class="parameter-options">
          <button type="button" class="text-button select-parameters" data-category="${escapeHtml(category)}">Select all</button>
          ${parameters
            .map(
              (parameter) => `
                <label class="check-option">
                  <input type="checkbox" data-parameter-category="${escapeHtml(category)}" value="${escapeHtml(parameter)}" ${selected.has(parameter) ? "checked" : ""} />
                  <span>${escapeHtml(parameter)}</span>
                </label>
              `,
            )
            .join("")}
        </div>
      </details>
      ${
        cards.length
          ? `<div class="charts-grid">${cards.map((card) => card.html).join("")}</div>`
          : '<p class="empty-note">Select parameters with numerical readings to see their trends.</p>'
      }
      <section class="summary-section">
        <div class="subsection-title"><p class="eyebrow">LATEST VS PREVIOUS</p><h4>Numerical changes</h4></div>
        ${renderSummaryTable(selectedData)}
      </section>
      ${renderQualitativeTable(selectedData)}
      ${showHistory.checked ? renderHistoryTable(selectedData, category) : ""}
    </section>
  `;
}

function renderDashboard() {
  if (!readings.length) {
    return;
  }

  const categories = uniqueSorted(readings.map((item) => item.panel));
  const selected = new Set(selectedCategories());
  const filtered = readings.filter((item) => selected.has(item.panel));
  renderMetrics(filtered);
  document.querySelector("#toggle-categories").textContent =
    selected.size === categories.length ? "Deselect all" : "Select all";
  categoryResults.innerHTML = selected.size
    ? categories
        .filter((category) => selected.has(category))
        .map((category) => renderCategory(category, readings.filter((item) => item.panel === category)))
        .join("")
    : '<div class="empty-state"><h3>No categories selected</h3><p>Select a medical category above to show results.</p></div>';

  categoryResults.querySelectorAll("[data-parameter-category]").forEach((input) => {
    input.addEventListener("change", () => {
      const selection = parameterSelections.get(input.dataset.parameterCategory);
      if (input.checked) {
        selection.add(input.value);
      } else {
        selection.delete(input.value);
      }
      renderDashboard();
    });
  });

  categoryResults.querySelectorAll(".select-parameters").forEach((button) => {
    button.addEventListener("click", () => {
      const category = button.dataset.category;
      parameterSelections.set(category, new Set(uniqueSorted(readings.filter((item) => item.panel === category).map((item) => item.parameter))));
      renderDashboard();
    });
  });

  categoryResults.querySelectorAll("[data-download-category]").forEach((button) => {
    button.addEventListener("click", () => {
      const category = button.dataset.downloadCategory;
      downloadCategory(category, readings.filter((item) => item.panel === category));
    });
  });

  for (const card of categoryResults.querySelectorAll(".chart-card")) {
    const title = card.querySelector("h4").textContent;
    const chart = card.querySelector(".chart");
    const category = card.closest(".category-section").querySelector("h3").textContent;
    const unit = card.querySelector(".unit-pill").textContent;
    const categoryData = readings.filter((item) => item.panel === category && selected.has(category) && item.unit === unit);
    const series = chartLayout.value === "combined"
      ? categoryData.filter((item) => parameterSelections.get(category)?.has(item.parameter))
      : categoryData.filter((item) => item.parameter === title);
    Plotly.newPlot(
      chart,
      makeSeries(series, months),
      {
        autosize: true,
        height: 330,
        margin: { l: 54, r: 20, t: 18, b: 62 },
        paper_bgcolor: "transparent",
        plot_bgcolor: "transparent",
        font: { family: "Inter, ui-sans-serif, system-ui, sans-serif", color: "#637087", size: 11 },
        hovermode: "closest",
        showlegend: chartLayout.value === "combined",
        legend: { orientation: "h", y: -0.25, x: 0 },
        xaxis: { title: "Testing month", type: "date", tickformat: "%b %Y", dtick: "M1", rangeslider: { visible: true, thickness: 0.08 }, gridcolor: "#edf0f5" },
        yaxis: { title: unit, gridcolor: "#edf0f5", zerolinecolor: "#d8deea" },
      },
      {
        responsive: true,
        displaylogo: false,
        scrollZoom: true,
        toImageButtonOptions: { format: "png", scale: 3 },
      },
    );
  }
}

fileInput.addEventListener("change", (event) => {
  loadFile(event.target.files[0]);
  fileInput.value = "";
});

document.querySelector("#change-file").addEventListener("click", () => {
  fileInput.click();
});

document.querySelector("#toggle-categories").addEventListener("click", () => {
  const checkboxes = categoryFilters.querySelectorAll('input[type="checkbox"]');
  const shouldSelectAll = [...checkboxes].some((checkbox) => !checkbox.checked);
  checkboxes.forEach((checkbox) => {
    checkbox.checked = shouldSelectAll;
  });
  renderDashboard();
});

for (const control of [chartLayout, showValues, connectGaps, showHistory]) {
  control.addEventListener("change", renderDashboard);
}

for (const eventName of ["dragenter", "dragover"]) {
  uploadCard.addEventListener(eventName, (event) => {
    event.preventDefault();
    uploadCard.classList.add("dragging");
  });
}

for (const eventName of ["dragleave", "drop"]) {
  uploadCard.addEventListener(eventName, (event) => {
    event.preventDefault();
    uploadCard.classList.remove("dragging");
  });
}

uploadCard.addEventListener("drop", (event) => loadFile(event.dataTransfer.files[0]));
