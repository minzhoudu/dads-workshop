"use client";

const TEXTS = {
  sr: { title: "Program trenutno ne može da se prikaže", hint: "Proveri vezu, pa pokušaj ponovo.", again: "Pokušaj ponovo" },
  en: { title: "The app can't be shown right now", hint: "Check your connection and try again.", again: "Try again" },
};

/** The last resort, when the layout itself failed: it replaces the whole document, styles included. */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  // Nothing of the app can be relied on here, so the language comes straight from the cookie.
  const lang = typeof document !== "undefined" && /(?:^|; )lang=en/.test(document.cookie) ? "en" : "sr";
  const text = TEXTS[lang];
  return (
    <html lang={lang}>
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          background: "#0e1215",
          color: "#e3e8eb",
          fontFamily: "system-ui, sans-serif",
        }}
      >
        <div style={{ textAlign: "center", padding: 24 }}>
          <h1 style={{ fontSize: 20 }}>{text.title}</h1>
          <p style={{ color: "#9aa7b0" }}>{text.hint}</p>
          <button
            onClick={() => retry()}
            style={{ padding: "10px 16px", border: 0, borderRadius: 6, background: "#ff6a1a", color: "#0e1215", fontWeight: 600, cursor: "pointer" }}
          >
            {text.again}
          </button>
        </div>
      </body>
    </html>
  );
}
