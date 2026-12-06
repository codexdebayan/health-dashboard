# Medical History Dashboard

A static Vite dashboard for exploring medical test history. CSV parsing and charting happen in the browser; the selected file is not sent to Vercel or another server.

## Run locally

```sh
npm install
npm run dev
```

Choose a CSV with `Panel`, `Parameter`, optional `Unit`, and month columns named like `Jan_2025`. Multiple readings in a month can be separated with semicolons.

## Deploy to Vercel

Import this GitHub repository into Vercel and deploy. The project is configured to build with `npm run build` and serve the `dist` directory. No environment variables or private CSV file are needed. You can also deploy from the project directory with the Vercel CLI.

The private `medical_test_history.csv` file is intentionally ignored by Git. Each viewer selects a CSV from their own device.
