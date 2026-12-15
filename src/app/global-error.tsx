"use client";

/** The last resort, when the layout itself failed: it replaces the whole document, styles included. */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="sr">
      <body style={{ margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", background: "#0e1215", color: "#e3e8eb", fontFamily: "system-ui, sans-serif" }}>
        <div style={{ textAlign: "center", padding: 24 }}>
          <h1 style={{ fontSize: 20 }}>Program trenutno ne može da se prikaže</h1>
          <p style={{ color: "#9aa7b0" }}>Proveri vezu, pa pokušaj ponovo.</p>
          <button onClick={() => retry()} style={{ padding: "10px 16px", border: 0, borderRadius: 6, background: "#ff6a1a", color: "#0e1215", fontWeight: 600, cursor: "pointer" }}>
            Pokušaj ponovo
          </button>
        </div>
      </body>
    </html>
  );
}
