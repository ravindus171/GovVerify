// Image-based PDF pages preserve the browser's Unicode shaping without a PDF dependency.
export function imagePdf(pages: Uint8Array[], width: number, height: number) {
  const encode = (text: string) => new TextEncoder().encode(text);
  const chunks: Uint8Array[] = [encode("%PDF-1.4\n")];
  const offsets = [0];
  let length = chunks[0].length;
  const append = (chunk: Uint8Array) => {
    chunks.push(chunk);
    length += chunk.length;
  };
  function object(id: number, parts: (string | Uint8Array)[]) {
    offsets[id] = length;
    append(encode(id + " 0 obj\n"));
    parts.forEach((part) =>
      append(typeof part === "string" ? encode(part) : part),
    );
    append(encode("\nendobj\n"));
  }
  object(1, ["<< /Type /Catalog /Pages 2 0 R >>"]);
  object(2, [
    "<< /Type /Pages /Count " +
      pages.length +
      " /Kids [" +
      pages.map((_, i) => 3 + i * 3 + " 0 R").join(" ") +
      "] >>",
  ]);
  pages.forEach((jpeg, i) => {
    const id = 3 + i * 3;
    const content = "q 595.28 0 0 841.89 0 0 cm /Image Do Q";
    object(id, [
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Image " +
        (id + 1) +
        " 0 R >> >> /Contents " +
        (id + 2) +
        " 0 R >>",
    ]);
    object(id + 1, [
      "<< /Type /XObject /Subtype /Image /Width " +
        width +
        " /Height " +
        height +
        " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " +
        jpeg.length +
        " >>\nstream\n",
      jpeg,
      "\nendstream",
    ]);
    object(id + 2, [
      "<< /Length " +
        encode(content).length +
        " >>\nstream\n" +
        content +
        "\nendstream",
    ]);
  });
  const start = length;
  append(
    encode(
      "xref\n0 " +
        offsets.length +
        "\n0000000000 65535 f \n" +
        offsets
          .slice(1)
          .map((offset) => String(offset).padStart(10, "0") + " 00000 n \n")
          .join("") +
        "trailer\n<< /Size " +
        offsets.length +
        " /Root 1 0 R >>\nstartxref\n" +
        start +
        "\n%%EOF",
    ),
  );
  const bytes = new Uint8Array(length);
  let cursor = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, cursor);
    cursor += chunk.length;
  }
  return new Blob([bytes], { type: "application/pdf" });
}

export function wrapText(
  text: string,
  measure: (text: string) => number,
  width: number,
  lang: string,
) {
  const words = new Intl.Segmenter(lang, { granularity: "word" });
  const graphemes = new Intl.Segmenter(lang, { granularity: "grapheme" });
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const { segment } of words.segment(paragraph)) {
      if (measure(line + segment) <= width) {
        line += segment;
        continue;
      }
      if (line.trim()) lines.push(line.trimEnd());
      line = "";
      for (const { segment: glyph } of graphemes.segment(segment.trimStart())) {
        if (line && measure(line + glyph) > width) {
          lines.push(line);
          line = "";
        }
        line += glyph;
      }
    }
    lines.push(line.trimEnd());
  }
  return lines;
}
