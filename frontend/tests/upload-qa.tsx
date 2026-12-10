// Isolated browser checks using the production upload component; no API calls.
import { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "../src/i18n";
import "../src/styles.css";
import { ImageEditor, type EditorHandle } from "../src/features/input/ImageEditor";

function UploadQA() {
  const editor = useRef<EditorHandle>(null);
  const host = useRef<HTMLDivElement>(null);
  const [attached, setAttached] = useState(false);
  const [result, setResult] = useState("Not exported");
  async function choose(kind: string) {
    let file: File;
    const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    if (kind === "valid") {
      const canvas = document.createElement("canvas");
      canvas.width = 240; canvas.height = 120;
      const context = canvas.getContext("2d")!;
      context.fillStyle = "white"; context.fillRect(0, 0, 240, 120);
      context.fillStyle = "black"; context.font = "16px sans-serif";
      context.fillText("Synthetic upload QA", 15, 60);
      const blob = await new Promise<Blob>((resolve) => canvas.toBlob((value) => resolve(value!), "image/png"));
      file = new File([blob], "valid-qa.png", { type: "image/png" });
    } else if (kind === "oversized") {
      file = new File([signature, new Uint8Array(5 * 1024 * 1024 + 1 - signature.length)], "oversized-qa.png", { type: "image/png" });
    } else if (kind === "unreadable") {
      file = new File([signature, "not a decodable image"], "unreadable-qa.png", { type: "image/png" });
    } else {
      file = new File(["<svg xmlns='http://www.w3.org/2000/svg'></svg>"], "unsupported-qa.svg", { type: "image/svg+xml" });
    }
    const input = host.current!.querySelector<HTMLInputElement>('input[type="file"]')!;
    const transfer = new DataTransfer(); transfer.items.add(file);
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }
  return <main className="shell stack">
    <h1>Upload validation QA</h1>
    <p>Isolated test harness. Uses the production ImageEditor and real browser image decoding. No investigation or API submission.</p>
    <div className="actions">{["invalid", "oversized", "unreadable", "valid"].map((kind) => <button key={kind} className="btn btn-outline" type="button" onClick={() => void choose(kind)}>Test {kind} file</button>)}</div>
    <output aria-live="polite">Attachment: {attached ? "present" : "none"}</output>
    <div ref={host}><ImageEditor ref={editor} onReplace={setAttached} seedExample={false} busy={false} /></div>
    <button className="btn btn-outline" type="button" onClick={async () => {
      try { const blob = await editor.current!.export(); setResult(`Exported ${blob.type}: ${blob.size} bytes`); }
      catch { setResult("No image available for export"); }
    }}>Test flattened export</button>
    <output aria-live="polite">{result}</output>
  </main>;
}
createRoot(document.getElementById("root")!).render(<UploadQA />);
