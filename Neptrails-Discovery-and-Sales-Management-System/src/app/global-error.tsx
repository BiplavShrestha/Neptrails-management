"use client";

export default function GlobalError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100vh", background: "#f4f6f4", color: "#17221c", fontFamily: "system-ui, sans-serif" }}>
        <main style={{ maxWidth: 640, margin: "0 auto", padding: "4rem 1.5rem" }}>
          <h1 style={{ fontSize: "1.75rem" }}>Neptrails could not load</h1>
          <p role="alert">A temporary error stopped the application from opening. Try again.</p>
          <button onClick={retry} style={{ marginTop: "1rem", border: 0, borderRadius: 8, background: "#286146", color: "white", cursor: "pointer", font: "inherit", padding: "0.7rem 1rem" }} type="button">Try again</button>
        </main>
      </body>
    </html>
  );
}
