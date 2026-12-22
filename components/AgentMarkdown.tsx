import React from "react";
import ReactMarkdown from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";

interface AgentMarkdownProps {
  content: string;
  className?: string;
}

const joinClassNames = (...classNames: Array<string | undefined | false>) =>
  classNames.filter(Boolean).join(" ");

const AgentMarkdown: React.FC<AgentMarkdownProps> = ({
  content,
  className,
}) => {
  const normalizedContent = String(content || "").trim();
  if (!normalizedContent) return null;

  return (
    <div className={joinClassNames("agent-markdown", className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkBreaks]}
        components={{
          a: ({ href, children, ...props }) => (
            <a
              {...props}
              href={href}
              target="_blank"
              rel="noreferrer"
              className="text-[var(--accent-text)] underline decoration-[var(--accent-border)] underline-offset-4 transition-colors hover:text-[var(--accent-text-hover)]"
            >
              {children}
            </a>
          ),
          pre: ({ children }) => (
            <pre className="overflow-x-auto rounded-lg border border-[var(--border-primary)] bg-[var(--bg-primary)] px-3 py-2 font-mono text-[12px] leading-6 text-[var(--text-primary)]">
              {children}
            </pre>
          ),
          code: ({ className: codeClassName, children, ...props }) => {
            const text = String(children).replace(/\n$/, "");
            const isBlock =
              typeof codeClassName === "string" &&
              codeClassName.includes("language-");

            if (isBlock) {
              return (
                <code {...props} className={codeClassName}>
                  {text}
                </code>
              );
            }

            return (
              <code
                {...props}
                className="rounded-md border border-[var(--border-primary)] bg-[var(--bg-primary)] px-1.5 py-0.5 font-mono text-[12px] text-[var(--text-primary)]"
              >
                {text}
              </code>
            );
          },
          table: ({ children }) => (
            <div className="overflow-x-auto">
              <table className="min-w-full border-collapse text-left text-[12px] leading-5 text-[var(--text-secondary)]">
                {children}
              </table>
            </div>
          ),
          th: ({ children }) => (
            <th className="border border-[var(--border-primary)] bg-[var(--bg-primary)] px-3 py-2 font-semibold text-[var(--text-primary)]">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="border border-[var(--border-primary)] px-3 py-2 align-top">
              {children}
            </td>
          ),
        }}
      >
        {normalizedContent}
      </ReactMarkdown>
    </div>
  );
};

export default AgentMarkdown;