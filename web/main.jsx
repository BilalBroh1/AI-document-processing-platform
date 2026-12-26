import React, { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  Layers,
  Files,
  ScanLine,
  ChartNoAxesColumn,
  Upload,
  ChevronRight,
  Search,
  FileText,
  CircleCheck,
  CircleAlert,
  X,
  Database,
  ArrowUpRight,
  Play,
  Cpu,
  Download,
} from "lucide-react";
import "@fontsource-variable/inter";
import "./style.css";

const pages = ["Documents", "Review queue", "Benchmarks"];
const statuses = ["All", "Needs review", "Validated", "Approved"];
const status = (d) => (d.approved ? 3 : Object.keys(d.issues).length ? 1 : 2);
const money = (n) => "$" + n.toFixed(6);
const timing = (n) =>
  n >= 1000 ? (n / 1000).toFixed(2) + " s" : n.toFixed(2) + " ms";

async function api(path, options) {
  const response = await fetch("/api/" + path, options);
  const data = await response.json();
  if (!response.ok) throw data.detail;
  return data;
}

function App() {
  const [data, setData] = useState({ documents: [], runs: [] }),
    [page, setPage] = useState(0),
    [selected, select] = useState(null),
    [busy, setBusy] = useState(""),
    [error, setError] = useState("");
  const docs = data.documents,
    pending = docs.filter((d) => status(d) === 1),
    local = data.model === "local";
  async function action(label, task) {
    setBusy(label);
    setError("");
    try {
      await task?.();
      setData(await api("dashboard"));
    } catch (e) {
      setError(
        typeof e === "string"
          ? e
          : "Could not complete request. Check the API connection.",
      );
    } finally {
      setBusy("");
    }
  }
  useEffect(() => {
    action("Loading");
  }, []);
  function upload(file) {
    if (!file || busy) return;
    const body = new FormData();
    body.append("file", file);
    action("Extracting document", async () =>
      select(await api("documents", { method: "POST", body })),
    );
  }
  const load = () =>
    action("Loading samples", () => api("samples", { method: "POST" }));
  const run = () => {
    if (
      local ||
      confirm(
        `Send eight sample documents to ${data.model}? Quota or charges may apply.`,
      )
    )
      action("Running benchmark", () => api("benchmark", { method: "POST" }));
  };
  return (
    <div className="layout">
      <aside>
        <strong className="brand">
          <Layers size={29} />
          Folio
        </strong>
        <small>Workspace</small>
        {pages.map((p, i) => {
          const Icon = [Files, ScanLine, ChartNoAxesColumn][i];
          return (
            <button
              key={p}
              className={page === i ? "active" : ""}
              onClick={() => setPage(i)}
            >
              <Icon />
              {p}
              {i === 1 && !!pending.length && <b>{pending.length}</b>}
            </button>
          );
        })}
        <div className="bottom">
          <Cpu />
          <div>
            {local ? "Local parser" : data.model}
            <span>Extraction engine</span>
          </div>
        </div>
      </aside>
      <main>
        <header>
          <div>
            <h1>{pages[page]}</h1>
            <p>
              {
                [
                  "Track and verify your invoices and receipts.",
                  "Compare flagged fields with the original document.",
                  "Measure extraction quality on eight labeled text documents.",
                ][page]
              }
            </p>
          </div>
          {page === 2 ? (
            <button disabled={!!busy} className="primary" onClick={run}>
              <Play />
              Run benchmark
            </button>
          ) : (
            <label className="primary">
              <Upload />
              Upload document
              <input
                hidden
                type="file"
                accept={local ? ".txt" : ".txt,.png,.jpeg,.jpg,.pdf"}
                onChange={(e) => {
                  upload(e.target.files[0]);
                  e.target.value = "";
                }}
              />
            </label>
          )}
        </header>
        {error && <p role="alert">{error}</p>}
        {busy && <p role="status">{busy}…</p>}
        {page === 2 ? (
          <Benchmarks runs={data.runs} />
        ) : (
          <>
            {page === 0 && (
              <Stats
                items={[
                  [Files, "Total documents", docs.length],
                  [CircleAlert, "Needs review", pending.length],
                  [
                    CircleCheck,
                    "Approved",
                    docs.filter((d) => d.approved).length,
                  ],
                ]}
              />
            )}
            <section
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                upload(e.dataTransfer.files[0]);
              }}
            >
              <Documents
                key={page}
                docs={page ? pending : docs}
                select={select}
                review={page === 1}
                load={load}
                local={local}
                model={data.model}
              />
            </section>
          </>
        )}
      </main>
      {selected && (
        <Review
          doc={selected}
          close={() => select(null)}
          refresh={() => action("Updating")}
        />
      )}
    </div>
  );
}

function Stats({ items }) {
  return (
    <div className="stats">
      {items.map(([Icon, label, value]) => (
        <section key={label}>
          <i>
            <Icon />
          </i>
          <div>
            {label}
            <strong>{value}</strong>
          </div>
        </section>
      ))}
    </div>
  );
}

function Documents({ docs, select, review, load, local, model }) {
  const [q, search] = useState(""),
    [filter, setFilter] = useState(0);
  const rows = docs.filter(
    (d) =>
      (!filter || status(d) === filter) &&
      [d.name, d.fields.vendor, d.fields.number]
        .join(" ")
        .toLowerCase()
        .includes(q.toLowerCase()),
  );
  return (
    <>
      <div className="toolbar">
        <div className="search">
          <Search />
          <input
            placeholder="Search documents"
            value={q}
            onChange={(e) => search(e.target.value)}
          />
        </div>
        {!review && (
          <select
            aria-label="Filter status"
            value={filter}
            onChange={(e) => setFilter(+e.target.value)}
          >
            {statuses.map((s, i) => (
              <option key={s} value={i}>
                {i ? s : "All statuses"}
              </option>
            ))}
          </select>
        )}
      </div>
      {rows.length ? (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {["Document", "Issue date", "Total", "Status", ""].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.id} onClick={() => select(d)}>
                  <td>
                    <button className="name">
                      <i>
                        <FileText />
                      </i>
                      <div>
                        {d.fields.vendor || "Unknown vendor"}
                        <span>
                          {d.name}
                          {d.model === "sample" ? " · Sample" : ""}
                        </span>
                      </div>
                    </button>
                  </td>
                  <td>{d.fields.date || "—"}</td>
                  <td>
                    {d.fields.currency} {d.fields.total || "—"}
                  </td>
                  <td>
                    <em className={"s" + status(d)}>{statuses[status(d)]}</em>
                  </td>
                  <td>
                    <ChevronRight />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty">
          <i>{review ? <CircleCheck /> : <Upload />}</i>
          <h2>
            {docs.length
              ? "No matches"
              : review
                ? "All caught up"
                : "Drop your first document here"}
          </h2>
          {!review && !docs.length && (
            <>
              <p>
                {local
                  ? "TXT in local mode · Add a Gemini or OpenAI key for PDF, PNG and JPEG"
                  : `PDF, PNG, JPEG or TXT · Up to 8 MB · Sent to ${model}`}
              </p>
              <button onClick={load}>
                <Database />
                Load sample documents
              </button>
            </>
          )}
        </div>
      )}
      <footer>
        {rows.length} documents{" "}
        {docs.length > 0 && !review && (
          <span>
            {local ? "TXT only · Local parser" : `Uploads sent to ${model}`} · 8
            MB max
          </span>
        )}
      </footer>
    </>
  );
}

function Review({ doc, close, refresh }) {
  const [fields, setFields] = useState(doc.fields),
    [issues, setIssues] = useState(doc.issues),
    [error, setError] = useState("");
  const url = "/api/documents/" + doc.id;
  async function submit(e) {
    e.preventDefault();
    try {
      await api("documents/" + doc.id, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(fields),
      });
      close();
      refresh();
    } catch (e) {
      if (e && e.constructor === Object) setIssues(e);
      else setError("Could not approve document");
    }
  }
  return (
    <div className="shade">
      <section role="dialog" aria-label="Review document">
        <header>
          <h2>Review document</h2>
          <button aria-label="Close" onClick={close}>
            <X />
          </button>
        </header>
        <div className="review">
          <div className="preview">
            <a href={url} target="_blank" rel="noreferrer">
              {doc.name}
              <ArrowUpRight />
            </a>
            {doc.mime.startsWith("image") ? (
              <img src={url} alt="Source document" />
            ) : (
              <iframe title="Original" src={url} />
            )}
          </div>
          <form onSubmit={submit}>
            <h2>Extracted fields</h2>
            <p>
              {doc.model}
              {doc.model !== "sample" &&
                " · " + timing(doc.ms) + " · " + money(doc.cost)}
            </p>
            {Object.entries(fields).map(([k, v]) => (
              <label key={k}>
                {k}
                <input
                  className={issues[k] ? "flag" : ""}
                  value={v}
                  onChange={(e) =>
                    setFields({ ...fields, [k]: e.target.value })
                  }
                />
                {issues[k] && <span>{issues[k]}</span>}
              </label>
            ))}
            {error}
            <button className="primary">
              <CircleCheck />
              Approve document
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}

function Benchmarks({ runs }) {
  const [id, setId] = useState("");
  const run = runs.find((r) => r.created === id) || runs[0];
  useEffect(() => setId(""), [runs]);
  if (!run)
    return (
      <section className="empty">
        <i>
          <ChartNoAxesColumn />
        </i>
        <h2>No runs yet</h2>
        <p>Run a benchmark to compare 56 fields against the answer key.</p>
      </section>
    );
  return (
    <>
      <Stats
        items={[
          [ScanLine, "Field accuracy", (run.accuracy * 100).toFixed(1) + "%"],
          [ChartNoAxesColumn, "Mean latency", timing(run.ms)],
          [Cpu, "Estimated cost", money(run.cost)],
        ]}
      />
      <section>
        <div className="toolbar">
          <select
            aria-label="Run history"
            value={run.created}
            onChange={(e) => setId(e.target.value)}
          >
            {runs.map((r) => (
              <option key={r.created} value={r.created}>
                {r.model} · {new Date(r.created).toLocaleString()}
              </option>
            ))}
          </select>
          <a
            download="benchmark.json"
            href={
              "data:application/json;charset=utf-8," +
              encodeURIComponent(JSON.stringify(run, null, 2))
            }
          >
            <Download />
            JSON
          </a>
        </div>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {[
                  "Sample",
                  "Correct",
                  "Missed fields",
                  "Latency",
                  "Est. cost",
                ].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {run.rows.map((r) => (
                <tr key={r.name}>
                  <td>{r.name}</td>
                  <td>{7 - r.misses.length}/7</td>
                  <td>{r.misses.join(", ") || "—"}</td>
                  <td>{timing(r.ms)}</td>
                  <td>{money(r.cost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
