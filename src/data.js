const MONTHS = {
  Jan: 0,
  Feb: 1,
  Mar: 2,
  Apr: 3,
  May: 4,
  Jun: 5,
  Jul: 6,
  Aug: 7,
  Sep: 8,
  Oct: 9,
  Nov: 10,
  Dec: 11,
};

function getDateColumns(headers) {
  return headers
    .map((header) => {
      const match = /^([A-Za-z]{3})_(\d{4})$/.exec(header);
      if (!match || !(match[1] in MONTHS)) {
        return null;
      }

      const month = String(MONTHS[match[1]] + 1).padStart(2, "0");
      return {
        header,
        date: `${match[2]}-${month}-01`,
        monthLabel: `${match[1]} ${match[2]}`,
      };
    })
    .filter(Boolean)
    .sort((left, right) => left.date.localeCompare(right.date));
}

export function transformRows(rows) {
  if (!rows.length) {
    throw new Error("The CSV has no data rows.");
  }

  const headers = Object.keys(rows[0]).map((header) => header.trim());
  for (const required of ["Panel", "Parameter"]) {
    if (!headers.includes(required)) {
      throw new Error(`The CSV is missing the required "${required}" column.`);
    }
  }

  const dateColumns = getDateColumns(headers);
  if (!dateColumns.length) {
    throw new Error("No month columns found. Use headers such as Jan_2025.");
  }

  const readings = [];
  for (const source of rows) {
    const panel = String(source.Panel ?? "").trim();
    const parameter = String(source.Parameter ?? "").trim();
    const unit = String(source.Unit ?? "").trim() || "Not specified";
    if (!panel || !parameter) {
      continue;
    }

    for (const month of dateColumns) {
      const rawValue = source[month.header];
      if (rawValue == null || String(rawValue).trim() === "") {
        continue;
      }

      for (const reading of String(rawValue).split(";").map((value) => value.trim())) {
        if (!reading) {
          continue;
        }

        const numericValue = Number(reading);
        readings.push({
          panel,
          parameter,
          unit,
          date: month.date,
          monthLabel: month.monthLabel,
          reading,
          value: Number.isFinite(numericValue) ? numericValue : null,
        });
      }
    }
  }

  if (!readings.length) {
    throw new Error("No readings were found in the month columns.");
  }

  return {
    readings: readings.sort((left, right) => left.date.localeCompare(right.date)),
    months: dateColumns.map(({ date }) => date),
  };
}

const rounded = (value, places) => Number(value.toFixed(places));

export function summarize(readings) {
  const groups = new Map();
  for (const reading of readings) {
    if (reading.value === null) {
      continue;
    }

    const key = `${reading.parameter}\u0000${reading.unit}`;
    if (!groups.has(key)) {
      groups.set(key, { parameter: reading.parameter, unit: reading.unit, months: new Map() });
    }

    const group = groups.get(key);
    if (!group.months.has(reading.date)) {
      group.months.set(reading.date, []);
    }
    group.months.get(reading.date).push(reading.value);
  }

  return [...groups.values()]
    .map((group) => {
      const months = [...group.months.entries()].sort(([left], [right]) => left.localeCompare(right));
      const [latestDate, latestValues] = months[months.length - 1];
      const latestMin = Math.min(...latestValues);
      const latestMax = Math.max(...latestValues);
      const row = {
        parameter: group.parameter,
        unit: group.unit,
        latestMonth: latestDate,
        latestValue:
          latestValues.length > 1
            ? `${latestMin} - ${latestMax}`
            : rounded(latestMin, 3),
        previousValue: "",
        change: "",
        changePercent: "",
        direction: latestValues.length > 1 ? "Multiple readings" : "Insufficient history",
      };

      if (months.length >= 2 && latestValues.length === 1) {
        const previousValues = months[months.length - 2][1];
        if (previousValues.length === 1) {
          const previousValue = previousValues[0];
          const change = latestValues[0] - previousValue;
          row.previousValue = rounded(previousValue, 3);
          row.change = rounded(change, 3);
          row.changePercent = previousValue === 0 ? "" : rounded((change / previousValue) * 100, 2);
          row.direction = change > 0 ? "Increased" : change < 0 ? "Decreased" : "Unchanged";
        }
      }

      return row;
    })
    .sort((left, right) => left.parameter.localeCompare(right.parameter));
}

export function csvEscape(value) {
  let text = String(value ?? "");
  if (/^[=+\-@]/.test(text)) {
    text = `'${text}`;
  }
  return `"${text.replaceAll('"', '""')}"`;
}
