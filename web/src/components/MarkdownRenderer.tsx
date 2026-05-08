import ReactMarkdown from 'react-markdown';
import { memo } from 'react';

/** 使用主题 token，与主界面配色一致 */
export const Markdown = memo(({ children }: { children: string }) => {
  return (
    <ReactMarkdown
      components={{
        h1: ({ children }) => (
          <h1 className="mb-2 mt-4 text-xl font-bold tracking-tight first:mt-0">{children}</h1>
        ),
        h2: ({ children }) => (
          <h2 className="mb-2 mt-4 text-lg font-bold tracking-tight first:mt-0">{children}</h2>
        ),
        h3: ({ children }) => (
          <h3 className="mb-2 mt-4 text-base font-bold first:mt-0">{children}</h3>
        ),
        h4: ({ children }) => (
          <h4 className="mb-2 mt-4 text-sm font-bold first:mt-0">{children}</h4>
        ),
        ul: ({ children }) => <ul className="mb-3 list-disc pl-5">{children}</ul>,
        ol: ({ children }) => <ol className="mb-3 list-decimal pl-5">{children}</ol>,
        li: ({ children }) => <li className="my-0.5">{children}</li>,
        p: ({ children }) => <p className="mb-2 last:mb-0 leading-relaxed">{children}</p>,
        strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
        em: ({ children }) => <em className="italic">{children}</em>,
        blockquote: ({ children }) => (
          <blockquote className="mb-3 rounded-r-lg border-l-[3px] border-primary/50 bg-muted/50 py-2 pl-3 not-italic text-foreground/90">
            {children}
          </blockquote>
        ),
        hr: () => <hr className="my-5 border-border" />,
        a: ({ children, href, title }) => (
          <a
            href={href}
            title={title}
            className="font-medium text-primary underline decoration-primary/30 underline-offset-2 hover:decoration-primary"
            target="_blank"
            rel="noopener noreferrer"
          >
            {children}
          </a>
        ),
        del: ({ children }) => <del className="line-through opacity-80">{children}</del>,
        code: ({ children, className }) => {
          if (!className) {
            return (
              <code className="rounded-md border border-border bg-muted px-1.5 py-0.5 font-mono text-[0.85em] text-accent-foreground">
                {children}
              </code>
            );
          }
          return <code className={className}>{children}</code>;
        },
        pre: ({ children }) => (
          <pre className="mb-3 overflow-x-auto rounded-lg border border-border bg-muted/80 p-3 text-[13px] leading-relaxed">
            <code className="font-mono text-foreground">{children}</code>
          </pre>
        ),
      }}
    >
      {children}
    </ReactMarkdown>
  );
});
