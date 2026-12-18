# Service Usage Dashboard

A small FastAPI dashboard that reads `service-usage.json` from the project root. The source dataset is read-only from the application's perspective; the app never rewrites it.

## Install and run

From the project root, create a virtual environment:

```powershell
python -m venv .venv
```

Install dependencies:

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

Start the application:

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app
```

Open <http://127.0.0.1:8000>.

The interactive API documentation is available at <http://127.0.0.1:8000/docs>.

If `python` is not recognized, use the full path to your Python 3.10+ executable when creating the virtual environment.

## Dashboard behavior

- The service filter scopes request/error totals, error rate, daily latency series, valid cost, and applicable data-quality warnings.
- Error rate is calculated from summed errors divided by summed requests.
- Daily P95 values are shown as individual service/day measurements. Values from different services are never averaged and labeled as an overall P95.
- Negative costs are excluded from valid cost and cost-per-1,000-request calculations, and listed as warnings.
- Missing latency remains a gap in the chart. Duplicate rows are reported and retained as provided in request/error totals; the dashboard does not silently deduplicate source data.

## API

- `GET /api/services` returns normalized filter options.
- `GET /api/dashboard?service=all` returns filtered metrics, per-service daily latency observations, and quality warnings. Pass a service name to filter the response.