# StemMe API image. The worker (Phase 4) will reuse this base with a different
# entrypoint + the ML extra installed.
FROM python:3.11-slim

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

COPY pyproject.toml ./
COPY stemme ./stemme
RUN pip install --no-cache-dir .

EXPOSE 8000
CMD ["uvicorn", "stemme.main:app", "--host", "0.0.0.0", "--port", "8000"]
