
import re
from pathlib import Path

import pandas as pd
import plotly.express as px
import streamlit as st

# --------------------------------------------------
# PAGE CONFIGURATION
# --------------------------------------------------

st.set_page_config(
    page_title="Medical History Dashboard",
    page_icon="📊",
    layout="wide"
)

st.title("📊 Medical History Dashboard")
st.caption("Longitudinal health parameter analysis")

# --------------------------------------------------
# LOAD AND TRANSFORM DATA
# --------------------------------------------------

@st.cache_data
def load_data():
    path = Path(__file__).parent / "medical_test_history.csv"
    df = pd.read_csv(path, encoding="utf-8-sig")

    df.columns = df.columns.str.strip()
    df["Unit"] = df["Unit"].fillna("Not specified")

    date_columns = [
        col for col in df.columns
        if re.fullmatch(r"[A-Za-z]{3}_\d{4}", col)
    ]

    # Convert wide CSV into time-series format
    data = df.melt(
        id_vars=["Panel", "Parameter", "Unit"],
        value_vars=date_columns,
        var_name="Month",
        value_name="RawValue"
    )

    data["Date"] = pd.to_datetime(
        data["Month"],
        format="%b_%Y"
    )

    data = data.dropna(subset=["RawValue"])

    # Preserve multiple readings within the same month
    # Example: "11.29; 14.30"
    data["Reading"] = (
        data["RawValue"]
        .astype(str)
        .str.split(";")
    )

    data = data.explode("Reading")
    data["Reading"] = data["Reading"].str.strip()

    data["Value"] = pd.to_numeric(
        data["Reading"],
        errors="coerce"
    )

    return data.sort_values("Date")


df = load_data()

# --------------------------------------------------
# SIDEBAR FILTERS
# --------------------------------------------------

st.sidebar.header("Dashboard Filters")

categories = sorted(df["Panel"].unique())

selected_categories = st.sidebar.multiselect(
    "Select medical categories",
    options=categories,
    default=categories
)

chart_mode = st.sidebar.radio(
    "Chart layout",
    [
        "Combined by unit",
        "Individual parameter"
    ]
)

show_values = st.sidebar.checkbox(
    "Show values on charts",
    value=True
)

show_table = st.sidebar.checkbox(
    "Show historical data",
    value=True
)

connect_gaps = st.sidebar.checkbox(
    "Connect missing months",
    value=False
)

filtered_df = df[
    df["Panel"].isin(selected_categories)
].copy()

# --------------------------------------------------
# OVERALL SUMMARY
# --------------------------------------------------

c1, c2, c3, c4 = st.columns(4)

c1.metric(
    "Medical categories",
    filtered_df["Panel"].nunique()
)

c2.metric(
    "Test parameters",
    filtered_df["Parameter"].nunique()
)

c3.metric(
    "Recorded readings",
    len(filtered_df)
)

c4.metric(
    "Testing months",
    filtered_df["Date"].nunique()
)

st.divider()

# --------------------------------------------------
# CHART GENERATOR
# --------------------------------------------------

def generate_chart(data, title, unit):

    fig = px.line(
        data,
        x="Date",
        y="Value",
        color="Parameter",
        text="Value" if show_values else None,
        title=title,
        hover_data={
            "Date": "|%B %Y",
            "Value": ":.3f",
            "Unit": True,
            "Parameter": True
        },
        template="plotly_white"
    )

    fig.update_traces(
        line=dict(width=2.5),
        textposition="top center",
        connectgaps=connect_gaps
    )

    fig.update_layout(
        height=450,
        xaxis_title="Testing month",
        yaxis_title=unit,
        hovermode="closest",
        legend_title="Parameters",
        margin=dict(l=30, r=30, t=60, b=30)
    )

    fig.update_xaxes(
        tickformat="%b %Y",
        dtick="M1",
        rangeslider_visible=True
    )

    st.plotly_chart(
        fig,
        use_container_width=True,
        config={
            "displaylogo": False,
            "scrollZoom": True,
            "toImageButtonOptions": {
                "format": "png",
                "scale": 3
            }
        }
    )


# --------------------------------------------------
# NUMERICAL CHANGE SUMMARY
# --------------------------------------------------

def generate_summary(data):

    summary = []

    for (parameter, unit), group in data.groupby(
        ["Parameter", "Unit"]
    ):

        # Compare distinct months only.
        # Do not assume ordering of same-month readings.
        monthly = (
            group.groupby("Date")["Value"]
            .agg(["min", "max", "count"])
            .sort_index()
        )

        latest = monthly.iloc[-1]

        row = {
            "Parameter": parameter,
            "Unit": unit,
            "Latest month": monthly.index[-1].strftime("%b %Y"),
            "Latest value": latest["min"],
            "Previous value": None,
            "Change": None,
            "Change (%)": None,
            "Direction": "Insufficient history"
        }

        if latest["count"] > 1:
            row["Latest value"] = (
                f"{latest['min']} – {latest['max']}"
            )
            row["Direction"] = "Multiple readings"

        if len(monthly) >= 2:
            previous = monthly.iloc[-2]

            if (
                latest["count"] == 1
                and previous["count"] == 1
            ):
                current_value = latest["min"]
                previous_value = previous["min"]
                change = current_value - previous_value

                row["Previous value"] = previous_value
                row["Change"] = round(change, 3)

                if previous_value != 0:
                    row["Change (%)"] = round(
                        change / previous_value * 100, 2
                    )

                row["Direction"] = (
                    "Increased" if change > 0
                    else "Decreased" if change < 0
                    else "Unchanged"
                )

        summary.append(row)

    return pd.DataFrame(summary)


# --------------------------------------------------
# CATEGORY-WISE DASHBOARD
# --------------------------------------------------

if not selected_categories:
    st.info("Select at least one medical category.")
    st.stop()

tabs = st.tabs(selected_categories)

for category, tab in zip(selected_categories, tabs):

    with tab:

        st.header(f"{category} Analysis")

        category_df = filtered_df[
            filtered_df["Panel"] == category
        ]

        parameters = sorted(
            category_df["Parameter"].unique()
        )

        selected_parameters = st.multiselect(
            "Select test parameters",
            options=parameters,
            default=parameters,
            key=f"parameters_{category}"
        )

        category_df = category_df[
            category_df["Parameter"].isin(
                selected_parameters
            )
        ]

        numeric_df = category_df.dropna(
            subset=["Value"]
        )

        # Include missing months explicitly so Plotly
        # can display gaps instead of connecting them.
        all_dates = sorted(df["Date"].unique())

        chart_parts = []

        for (parameter, unit), group in numeric_df.groupby(
            ["Parameter", "Unit"]
        ):
            missing_dates = [
                date for date in all_dates
                if date not in group["Date"].values
            ]

            missing = pd.DataFrame({
                "Date": missing_dates,
                "Parameter": parameter,
                "Unit": unit,
                "Value": float("nan")
            })

            chart_parts.append(
                pd.concat([group, missing])
            )

        if chart_parts:

            chart_df = pd.concat(
                chart_parts,
                ignore_index=True
            ).sort_values("Date")

            st.subheader("Historical Trends")

            if chart_mode == "Combined by unit":

                for unit, unit_df in chart_df.groupby("Unit"):

                    generate_chart(
                        unit_df,
                        f"{category} — {unit}",
                        unit
                    )

            else:

                for (parameter, unit), parameter_df in (
                    chart_df.groupby(["Parameter", "Unit"])
                ):

                    generate_chart(
                        parameter_df,
                        parameter,
                        unit
                    )

            st.subheader("Latest vs Previous Results")

            st.dataframe(
                generate_summary(numeric_df),
                use_container_width=True,
                hide_index=True
            )

        else:
            st.info("No numerical readings available.")

        # Preserve qualitative and compound results
        qualitative_df = category_df[
            category_df["Value"].isna()
        ]

        if not qualitative_df.empty:

            st.subheader("Qualitative & Other Results")

            st.dataframe(
                qualitative_df[
                    ["Parameter", "Month", "Reading", "Unit"]
                ],
                use_container_width=True,
                hide_index=True
            )

        if show_table:

            st.subheader("Complete Historical Data")

            history = category_df.pivot_table(
                index=["Parameter", "Unit"],
                columns="Date",
                values="Reading",
                aggfunc=lambda x: "; ".join(map(str, x))
            )

            history.columns = [
                col.strftime("%b_%Y")
                for col in history.columns
            ]

            st.dataframe(
                history,
                use_container_width=True
            )

            st.download_button(
                label=f"Download {category} History",
                data=history.to_csv().encode("utf-8"),
                file_name=f"{category}_history.csv",
                mime="text/csv",
                key=f"download_{category}"
            )

st.divider()

st.caption(
    "For historical tracking only. Numerical increases "
    "or decreases do not necessarily indicate improvement "
    "or deterioration. Verify results with original reports."
)
