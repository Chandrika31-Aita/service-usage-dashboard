"""FastAPI routes for the service usage dashboard."""

from pathlib import Path

from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .data import DatasetError, dashboard_data, load_records, service_options


APP_DIR = Path(__file__).resolve().parent
app = FastAPI(title="Service Usage Dashboard", version="1.0.0")
app.mount("/static", StaticFiles(directory=APP_DIR / "static"), name="static")


def read_dataset():
    try:
        return load_records()
    except DatasetError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.get("/", include_in_schema=False)
def index():
    return FileResponse(APP_DIR / "static" / "index.html")


@app.get("/api/services")
def get_services():
    return {"services": service_options(read_dataset())}


@app.get("/api/dashboard")
def get_dashboard(service: str = Query(default="all", min_length=1)):
    records = read_dataset()
    try:
        return dashboard_data(records, service)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
