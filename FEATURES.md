# Snowflake Analytics features

[Project overview](README.md) · [Quick start](README.md#quick-start) · [CLI](README.md#command-line) · [Guide](GUIDE.md)

## Review credit usage

- Explore metered compute and cloud services credits by warehouse over time.
- Compare query compute with estimated idle compute and [check hourly coverage](GUIDE.md#read-the-credit-breakdown).
- Select a date range in the local dashboard and compare usage with query volume.

## Investigate slow queries

- Compare execution percentiles, queue times, cache reads and bytes scanned or spilled.
- Filter query history by warehouse, user or query tag to isolate a workload.

## Automate reports

- Run reports from the CLI or embed the typed analytics client in a Node.js application.
- Check `resultsMayBeCapped` before interpreting totals and narrow the reporting window to inspect additional groups.

[Local dashboard](README.md#local-dashboard) · [CLI](GUIDE.md#cli) · [TypeScript library](GUIDE.md#typescript-library) · [Check whether a report reached its limit](GUIDE.md#check-whether-a-report-reached-its-limit)
