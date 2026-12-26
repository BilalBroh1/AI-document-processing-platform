import json
import os

import httpx
import pytest
from fastapi.testclient import TestClient
from openai import OpenAI

os.environ["DATABASE_URL"] = "sqlite://"
os.environ.pop("OPENAI_API_KEY", None)
from app import extraction, main
from app.benchmark import samples
from sqlalchemy import create_engine
from sqlalchemy.pool import StaticPool


@pytest.fixture
def client(monkeypatch):
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    main.Base.metadata.create_all(engine)
    monkeypatch.setattr(main, "engine", engine)
    return TestClient(main.app)


def test_review(client):
    name, data, truth = next(samples())
    doc = client.post("/api/documents", files={"file": (name, data)}).json()
    assert "number" in doc["issues"]
    url = "/api/documents/" + doc["id"]
    assert client.get(url).content == data
    invalid = client.put(
        url, json={**truth, "total": "1", "currency": "ZZZ", "date": "2026-02-30"}
    )
    assert invalid.status_code == 422
    assert set(invalid.json()["detail"]) == {"total", "currency", "date"}
    assert client.put(url, json=truth).json()["approved"]
    saved = client.get("/api/dashboard").json()["documents"][0]
    assert saved["fields"] == truth and not saved["original"]["number"]


def test_samples_and_benchmark(client):
    for _ in range(2):
        assert client.post("/api/samples").is_success
    result = client.post("/api/benchmark").json()
    assert result["accuracy"] == 53 / 56
    assert result["ms"] > 0 and result["cost"] == 0
    dashboard = client.get("/api/dashboard").json()
    assert dashboard["runs"] == [result]
    assert len(dashboard["documents"]) == 8


@pytest.mark.parametrize("data", [b"", b"%PDF-1.7", b"\x00\xff", b"x" * 8388609])
def test_invalid_local_upload(client, data):
    assert (
        client.post("/api/documents", files={"file": ("receipt", data)}).status_code
        == 400
    )


@pytest.mark.parametrize(
    ("mime", "kind"),
    [
        ("application/pdf", "input_file"),
        ("image/png", "input_image"),
        ("text/plain", "input_text"),
    ],
)
def test_openai(monkeypatch, mime, kind):
    _, data, truth = next(samples())

    def respond(request):
        body = json.loads(request.content)
        assert body["input"][0]["content"][0]["type"] == kind
        assert body["text"]["format"]["strict"]
        output = json.dumps({"fields": truth, "uncertain": ["number"]})
        return httpx.Response(
            200,
            json={
                "id": "resp_test",
                "object": "response",
                "status": "completed",
                "model": body["model"],
                "output": [
                    {
                        "type": "message",
                        "id": "msg_test",
                        "role": "assistant",
                        "status": "completed",
                        "content": [
                            {"type": "output_text", "text": output, "annotations": []}
                        ],
                    }
                ],
                "usage": {
                    "input_tokens": 100,
                    "output_tokens": 20,
                    "total_tokens": 120,
                },
            },
        )

    sdk = OpenAI(
        api_key="mock", http_client=httpx.Client(transport=httpx.MockTransport(respond))
    )
    monkeypatch.setattr(extraction, "OpenAI", lambda **kw: sdk)
    monkeypatch.setattr(extraction, "MODEL", "gpt-4.1-mini")
    result = extraction.extract(data, mime)
    assert result["fields"] == truth
    assert list(result["issues"]) == ["number"]
    assert result["cost"] == pytest.approx(0.000072)
