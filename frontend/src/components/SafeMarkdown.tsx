import ReactMarkdown from "react-markdown";

/** Untrusted AI prose: formatting only, with no HTML, images or actionable URLs. */
export function SafeMarkdown({ children }: { children: string }) {
  return (
    <div className="report-formatted">
      <ReactMarkdown
        skipHtml
        allowedElements={[
          "p",
          "strong",
          "em",
          "ul",
          "ol",
          "li",
          "h1",
          "h2",
          "h3",
          "h4",
          "blockquote",
          "code",
          "pre",
          "br",
        ]}
        unwrapDisallowed
        components={{
          h1: ({ children }) => <h3>{children}</h3>,
          h2: ({ children }) => <h3>{children}</h3>,
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
