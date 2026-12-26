import httpx
import os
from datetime import UTC, datetime
from io import BytesIO
from pathlib import Path
from uuid import uuid4

from fastapi import FastAPI, HTTPException, Response, UploadFile
from fastapi.staticfiles import StaticFiles
from openai import OpenAIError
from PIL import Image
from sqlalchemy import JSON, Column, LargeBinary, String, create_engine, select
from sqlalchemy.orm import DeclarativeBase, Session

from .benchmark import evaluate, samples
from .extraction import MODEL, Fields, extract, local_parse, validate


class Base(DeclarativeBase):
    pass


class Document(Base):
    __tablename__ = "documents"
    id = Column(String, primary_key=True)
    data = Column(LargeBinary)
    mime = Column(String)
    info = Column(JSON)


class Run(Base):
    __tablename__ = "runs"
    id = Column(String, primary_key=True)
    result = Column(JSON)


engine = create_engine(
    os.getenv("DATABASE_URL", "sqlite:///ledger.db"), pool_pre_ping=True
)
Base.metadata.create_all(engine)
app = FastAPI(title="Folio")


def save(db, name, data, mime, result, identifier=None):
    info = dict(
        id=identifier or uuid4().hex,
        name=name,
        mime=mime,
        created=datetime.now(UTC).isoformat(),
        original=result["fields"],
        approved=False,
        **result,
    )
    db.add(Document(id=info["id"], data=data, mime=mime, info=info))
    return info


@app.get("/api/dashboard")
def dashboard():
    with Session(engine) as db:
        docs = list(db.scalars(select(Document.info)))
        runs = list(db.scalars(select(Run.result).order_by(Run.id.desc()).limit(10)))
        return {
            "model": MODEL,
            "documents": sorted(docs, key=lambda d: d["created"], reverse=True),
            "runs": runs,
        }


@app.post("/api/samples")
def load_samples():
    with Session(engine) as db:
        for name, data, _ in reversed(list(samples())):
            if db.get(Document, name) is None:
                fields = local_parse(data).fields.model_dump()
                save(
                    db,
                    name,
                    data,
                    "text/plain",
                    {
                        "model": "sample",
                        "fields": fields,
                        "issues": validate(fields),
                        "ms": 0,
                        "cost": 0,
                    },
                    name,
                )
        db.commit()
    return {"ok": True}


def detect(data):
    if not data or len(data) > 8 * 1024**2:
        raise HTTPException(400, "Choose a nonempty file up to 8 MB.")
    if data.startswith(b"%PDF-"):
        return "application/pdf"
    try:
        if b"\x00" not in data and data.decode().strip():
            return "text/plain"
    except UnicodeDecodeError:
        pass
    try:
        with Image.open(BytesIO(data), formats=["JPEG", "PNG"]) as image:
            if image.width * image.height > 20000000:
                raise ValueError
            mime = Image.MIME[image.format]
            image.verify()
            return mime
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError):
        raise HTTPException(400, "Expected TXT, PDF, JPEG or PNG up to 20 megapixels.")


@app.post("/api/documents")
def upload(file: UploadFile):
    data = file.file.read(8 * 1024**2 + 1)
    mime = detect(data)
    if MODEL == "local" and mime != "text/plain":
        raise HTTPException(
            400,
            "Set GEMINI_API_KEY or OPENAI_API_KEY for PDFs and images. Local mode supports TXT.",
        )
    result = extract(data, mime)
    with Session(engine) as db:
        info = save(db, file.filename, data, mime, result)
        db.commit()
        return info


def find(db, id):
    doc = db.get(Document, id)
    if doc is None:
        raise HTTPException(404, "Document not found")
    return doc


@app.get("/api/documents/{id}")
def source(id: str):
    with Session(engine) as db:
        doc = find(db, id)
        return Response(
            doc.data, media_type=doc.mime, headers={"X-Content-Type-Options": "nosniff"}
        )


@app.put("/api/documents/{id}")
def approve(id: str, fields: Fields):
    values = {k: v.strip() for k, v in fields.model_dump().items()}
    values["currency"] = values["currency"].upper()
    issues = validate(values)
    if issues:
        raise HTTPException(422, issues)
    with Session(engine) as db:
        doc = find(db, id)
        doc.info = {**doc.info, "fields": values, "approved": True, "issues": {}}
        db.commit()
        return doc.info


@app.post("/api/benchmark")
def benchmark():
    result = evaluate()
    with Session(engine) as db:
        db.add(Run(id=result["created"], result=result))
        db.commit()
    return result


@app.exception_handler(httpx.HTTPStatusError)
async def gemini_error(request, exc):
    from fastapi.responses import JSONResponse

    code = exc.response.status_code
    message = {
        429: "Gemini quota reached. Try again later.",
        404: "Check GEMINI_MODEL availability.",
        400: "Check the Gemini key, model and document.",
        403: "Check Gemini key permissions.",
    }.get(code, "Gemini request failed.")
    return JSONResponse({"detail": message}, status_code=429 if code == 429 else 502)


@app.exception_handler(httpx.HTTPError)
@app.exception_handler(OpenAIError)
@app.exception_handler(ValueError)
async def provider_error(request, exc):
    from fastapi.responses import JSONResponse

    return JSONResponse(
        {"detail": "Extraction failed. Check the file, API key and quota."},
        status_code=502,
    )


if Path("web/dist").exists():
    app.mount("/", StaticFiles(directory="web/dist", html=True))
