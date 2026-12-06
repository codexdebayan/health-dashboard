import test from "node:test";
import assert from "node:assert/strict";
import { csvEscape, summarize, transformRows } from "../src/data.js";

test("transforms wide month columns into sorted readings and preserves compound values", () => {
  const result = transformRows([
    {
      Panel: "Blood",
      Parameter: "Marker A",
      Unit: "mg/dL",
      Feb_2025: "14.30; 11.29",
      Jan_2025: "9",
      "Other column": "ignored",
    },
  ]);

  assert.deepEqual(result.months, ["2025-01-01", "2025-02-01"]);
  assert.deepEqual(
    result.readings.map(({ date, reading, value }) => [date, reading, value]),
    [
      ["2025-01-01", "9", 9],
      ["2025-02-01", "14.30", 14.3],
      ["2025-02-01", "11.29", 11.29],
    ],
  );
});

test("summarizes distinct months and reports multiple latest readings", () => {
  const { readings } = transformRows([
    { Panel: "Blood", Parameter: "Marker A", Unit: "mg/dL", Jan_2025: "10", Feb_2025: "12; 14" },
    { Panel: "Blood", Parameter: "Marker B", Unit: "", Jan_2025: "positive", Feb_2025: "negative" },
  ]);

  const result = summarize(readings);
  assert.deepEqual(result[0], {
    parameter: "Marker A",
    unit: "mg/dL",
    latestMonth: "2025-02-01",
    latestValue: "12 - 14",
    previousValue: "",
    change: "",
    changePercent: "",
    direction: "Multiple readings",
  });
  assert.equal(result.length, 1);
});

test("rejects CSV files without month columns and escapes spreadsheet formulas", () => {
  assert.throws(
    () => transformRows([{ Panel: "Blood", Parameter: "Marker A", Jan2025: "10" }]),
    /No month columns/,
  );
  assert.equal(csvEscape("=SUM(A1:A2)"), "\"'=SUM(A1:A2)\"");
});
