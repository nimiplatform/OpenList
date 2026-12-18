import {
  Check,
  Code2,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Music,
  Play,
  Plus,
  Sparkles,
  Square,
  Star,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import {
  formatBytes,
  formatModifiedDate,
  parseCsvRows,
} from '@/openlist/fs-engine';
import { getMountDisplayName, I18N } from '@/openlist/i18n';
import type { AppLocale, StorageMount, VirtualNode } from '@/openlist/types';

export interface FilePreviewModalProps {
  readonly file: VirtualNode | null;
  readonly mount: StorageMount | null;
  readonly locale: AppLocale;
  readonly onClose: () => void;
  readonly onToggleStar: (nodeId: string) => void;
  readonly onUpdateTags: (nodeId: string, tags: readonly string[]) => void;
  readonly onCopyPath: (path: string) => void;
  readonly onDownload: (file: VirtualNode) => void;
  readonly onOpenDigestAi: (file: VirtualNode) => void;
}

function renderInlineMarkdown(text: string): ReactNode[] {
  const tokens: ReactNode[] = [];
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null = pattern.exec(text);
  let key = 0;

  while (match !== null) {
    if (match.index > lastIndex) {
      tokens.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('`') && token.endsWith('`')) {
      tokens.push(
        <code
          key={key++}
          className="rounded bg-[var(--ol-surface-subtle)] px-1.5 py-0.5 font-mono text-[0.85em] text-[var(--ol-accent)]"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      tokens.push(
        <strong key={key++} className="font-semibold text-[var(--ol-text)]">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      tokens.push(
        <em key={key++} className="italic">
          {token.slice(1, -1)}
        </em>,
      );
    }
    lastIndex = match.index + token.length;
    match = pattern.exec(text);
  }
  if (lastIndex < text.length) {
    tokens.push(text.slice(lastIndex));
  }
  return tokens;
}

/**
 * Pure React Markdown renderer (no dangerouslySetInnerHTML) supporting headings,
 * blockquotes, fenced code blocks, GFM tables, task lists, bullet/numbered lists, and paragraphs.
 */
function MarkdownViewer({ content }: { readonly content: string }) {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i]!.trim().startsWith('```')) {
        codeLines.push(lines[i]!);
        i += 1;
      }
      i += 1;
      blocks.push(
        <div
          key={blockKey++}
          className="my-3 overflow-hidden rounded-xl border border-[var(--ol-border)] bg-[var(--ol-bg)]"
        >
          {lang && (
            <div className="border-b border-[var(--ol-border)] px-3 py-1 font-mono text-[10px] uppercase text-[var(--ol-muted)]">
              {lang}
            </div>
          )}
          <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed text-[var(--ol-text)]">
            <code>{codeLines.join('\n')}</code>
          </pre>
        </div>,
      );
      continue;
    }

    // Headings
    if (trimmed.startsWith('### ')) {
      blocks.push(
        <h3 key={blockKey++} className="mt-4 mb-1.5 text-sm font-bold text-[var(--ol-text)]">
          {renderInlineMarkdown(trimmed.slice(4))}
        </h3>,
      );
      i += 1;
      continue;
    }
    if (trimmed.startsWith('## ')) {
      blocks.push(
        <h2
          key={blockKey++}
          className="mt-5 mb-2 border-b border-[var(--ol-border)] pb-1 text-base font-bold text-[var(--ol-text)]"
        >
          {renderInlineMarkdown(trimmed.slice(3))}
        </h2>,
      );
      i += 1;
      continue;
    }
    if (trimmed.startsWith('# ')) {
      blocks.push(
        <h1 key={blockKey++} className="mb-3 text-xl font-extrabold tracking-tight text-[var(--ol-text)]">
          {renderInlineMarkdown(trimmed.slice(2))}
        </h1>,
      );
      i += 1;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('> ')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i]!.trim().startsWith('> ')) {
        quoteLines.push(lines[i]!.trim().slice(2));
        i += 1;
      }
      blocks.push(
        <blockquote
          key={blockKey++}
          className="my-3 rounded-r-lg border-l-4 border-[var(--ol-accent)] bg-[var(--ol-accent-soft)]/50 px-3.5 py-2 text-xs leading-relaxed text-[var(--ol-text-secondary)]"
        >
          {renderInlineMarkdown(quoteLines.join(' '))}
        </blockquote>,
      );
      continue;
    }

    // Markdown Table
    if (trimmed.startsWith('|') && i + 1 < lines.length && lines[i + 1]!.trim().startsWith('|---')) {
      const parseCells = (rowStr: string) =>
        rowStr
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());
      const headers = parseCells(trimmed);
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i]!.trim().startsWith('|')) {
        bodyRows.push(parseCells(lines[i]!));
        i += 1;
      }
      blocks.push(
        <div
          key={blockKey++}
          className="my-3 overflow-x-auto rounded-xl border border-[var(--ol-border)]"
        >
          <table className="w-full border-collapse text-left text-xs">
            <thead className="bg-[var(--ol-surface-subtle)]">
              <tr>
                {headers.map((h, idx) => (
                  <th
                    key={idx}
                    className="border-b border-[var(--ol-border)] px-3 py-2 font-semibold text-[var(--ol-text)]"
                  >
                    {renderInlineMarkdown(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {bodyRows.map((row, rIdx) => (
                <tr key={rIdx} className="border-b border-[var(--ol-border)] last:border-b-0">
                  {row.map((cell, cIdx) => (
                    <td key={cIdx} className="px-3 py-2 text-[var(--ol-text-secondary)]">
                      {renderInlineMarkdown(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // Unordered or checklist items
    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i]!.trim())) {
        items.push(lines[i]!.trim().replace(/^[-*]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={blockKey++} className="my-2 space-y-1.5 pl-4 text-xs leading-relaxed text-[var(--ol-text-secondary)]">
          {items.map((item, idx) => {
            const checkedMatch = item.match(/^\[(x|X| )\]\s+(.*)$/);
            if (checkedMatch) {
              const checked = checkedMatch[1]!.toLowerCase() === 'x';
              return (
                <li key={idx} className="flex list-none items-start gap-2 -ml-4">
                  <span
                    className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px] ${
                      checked
                        ? 'border-[var(--ol-emerald)] bg-[var(--ol-emerald)] text-white'
                        : 'border-[var(--ol-border-strong)] bg-[var(--ol-surface)]'
                    }`}
                  >
                    {checked ? '✓' : ''}
                  </span>
                  <span className={checked ? 'line-through opacity-75' : ''}>
                    {renderInlineMarkdown(checkedMatch[2]!)}
                  </span>
                </li>
              );
            }
            return (
              <li key={idx} className="list-disc">
                {renderInlineMarkdown(item)}
              </li>
            );
          })}
        </ul>,
      );
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i]!.trim())) {
        items.push(lines[i]!.trim().replace(/^\d+\.\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ol key={blockKey++} className="my-2 list-decimal space-y-1.5 pl-5 text-xs leading-relaxed text-[var(--ol-text-secondary)]">
          {items.map((item, idx) => (
            <li key={idx}>{renderInlineMarkdown(item)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    // Paragraph
    blocks.push(
      <p key={blockKey++} className="my-2 text-xs leading-relaxed text-[var(--ol-text-secondary)]">
        {renderInlineMarkdown(trimmed)}
      </p>,
    );
    i += 1;
  }

  return <div className="max-w-none">{blocks}</div>;
}

export function FilePreviewModal({
  file,
  mount,
  locale,
  onClose,
  onToggleStar,
  onUpdateTags,
  onCopyPath,
  onDownload,
  onOpenDigestAi,
}: FilePreviewModalProps) {
  const t = I18N[locale];
  const [rawMode, setRawMode] = useState(false);
  const [zoomPct, setZoomPct] = useState(100);
  const [copiedPath, setCopiedPath] = useState(false);
  const [newTagInput, setNewTagInput] = useState('');
  const [synthPlaying, setSynthPlaying] = useState(false);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const synthTimerRef = useRef<number | null>(null);

  const stopSynthPreview = () => {
    if (synthTimerRef.current !== null) {
      window.clearTimeout(synthTimerRef.current);
      synthTimerRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setSynthPlaying(false);
  };

  useEffect(() => {
    setRawMode(false);
    setZoomPct(100);
    setCopiedPath(false);
    setNewTagInput('');
    stopSynthPreview();
    return () => stopSynthPreview();
  }, [file?.id]);

  useEffect(() => {
    if (!file) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (document.activeElement?.tagName.toUpperCase() === 'NIMI-SHELL') return;
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [file, onClose]);

  const parsedJson = useMemo(() => {
    if (!file || file.previewKind !== 'json' || !file.content) return null;
    try {
      const parsed = JSON.parse(file.content);
      return { valid: true, formatted: JSON.stringify(parsed, null, 2) };
    } catch {
      return { valid: false, formatted: file.content };
    }
  }, [file]);

  const parsedCsv = useMemo(() => {
    if (!file || file.previewKind !== 'csv' || !file.content) return null;
    return parseCsvRows(file.content);
  }, [file]);

  if (!file) return null;

  const isTextDigestible =
    file.previewKind === 'markdown' ||
    file.previewKind === 'csv' ||
    file.previewKind === 'json' ||
    file.previewKind === 'code' ||
    file.previewKind === 'text' ||
    Boolean(file.content);

  const handlePlaySynth = () => {
    if (synthPlaying) {
      stopSynthPreview();
      return;
    }
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    audioCtxRef.current = ctx;
    setSynthPlaying(true);

    const notes = [329.63, 392.0, 493.88, 587.33];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = ctx.currentTime + idx * 0.28;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.08, start + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.55);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.6);
    });

    synthTimerRef.current = window.setTimeout(() => {
      stopSynthPreview();
    }, 1850);
  };

  const handleAddTag = () => {
    const clean = newTagInput.trim().toLowerCase().replace(/^#+/, '');
    if (!clean) return;
    onUpdateTags(file.id, [...file.tags, clean]);
    setNewTagInput('');
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="openlist-preview-title"
        data-testid="openlist-preview-modal"
        className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[var(--ol-border-strong)] bg-[var(--ol-surface)] shadow-2xl"
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--ol-border)] px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--ol-accent-soft)] text-[var(--ol-accent)]">
              {file.previewKind === 'image' ? (
                <ImageIcon className="h-4 w-4" aria-hidden="true" />
              ) : file.previewKind === 'audio' ? (
                <Music className="h-4 w-4" aria-hidden="true" />
              ) : file.previewKind === 'csv' ? (
                <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
              ) : file.previewKind === 'code' || file.previewKind === 'json' ? (
                <Code2 className="h-4 w-4" aria-hidden="true" />
              ) : (
                <FileText className="h-4 w-4" aria-hidden="true" />
              )}
            </span>
            <div className="min-w-0">
              <h2
                id="openlist-preview-title"
                className="truncate text-sm font-bold text-[var(--ol-text)]"
              >
                {file.name}
              </h2>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--ol-muted)]">
                <code className="truncate font-mono text-[var(--ol-accent)]">{file.path}</code>
                {mount && (
                  <span>· {getMountDisplayName(mount, locale)}</span>
                )}
                <span>· {formatBytes(file.sizeBytes)}</span>
                <span>· {formatModifiedDate(file.modifiedAt, locale)}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                onCopyPath(file.path);
                setCopiedPath(true);
                window.setTimeout(() => setCopiedPath(false), 1600);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--ol-border)] bg-[var(--ol-surface-subtle)] px-2.5 py-1.5 text-xs font-medium text-[var(--ol-text-secondary)] hover:bg-[var(--ol-surface-hover)]"
            >
              {copiedPath ? (
                <Check className="h-3.5 w-3.5 text-[var(--ol-emerald)]" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{t.actionCopyPath}</span>
            </button>

            <button
              type="button"
              onClick={() => onDownload(file)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--ol-accent)] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[var(--ol-accent-hover)]"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.actionDownload}</span>
            </button>

            {isTextDigestible && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenDigestAi(file);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--ol-violet)]/35 bg-[var(--ol-violet-soft)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ol-violet)] hover:opacity-90"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.actionDigestAi}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onToggleStar(file.id)}
              aria-label={file.starred ? t.actionUnstar : t.actionStar}
              className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
                file.starred
                  ? 'border-[var(--ol-amber)]/40 bg-[var(--ol-amber-soft)] text-[var(--ol-amber)]'
                  : 'border-[var(--ol-border)] text-[var(--ol-muted)] hover:bg-[var(--ol-surface-subtle)]'
              }`}
            >
              <Star className={`h-4 w-4 ${file.starred ? 'fill-current' : ''}`} aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ol-muted)] hover:bg-[var(--ol-surface-subtle)] hover:text-[var(--ol-text)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Sub-bar: Tags + Mode toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--ol-border)] bg-[var(--ol-surface-subtle)]/50 px-5 py-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-[var(--ol-muted)]">
              {t.previewTagsLabel}:
            </span>
            {file.tags.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1 rounded-full border border-[var(--ol-border)] bg-[var(--ol-surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--ol-text-secondary)]"
              >
                #{tag}
                <button
                  type="button"
                  onClick={() =>
                    onUpdateTags(
                      file.id,
                      file.tags.filter((existing) => existing !== tag),
                    )
                  }
                  aria-label={`Remove tag ${tag}`}
                  className="text-[var(--ol-muted)] hover:text-[var(--ol-rose)]"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </span>
            ))}
            <div className="inline-flex items-center rounded-full border border-[var(--ol-border)] bg-[var(--ol-surface)] px-2 py-0.5">
              <input
                type="text"
                value={newTagInput}
                onChange={(e) => setNewTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddTag();
                  }
                }}
                placeholder={t.previewAddTagPlaceholder}
                className="w-24 bg-transparent text-[11px] text-[var(--ol-text)] outline-none placeholder:text-[var(--ol-muted)]"
              />
              <button
                type="button"
                onClick={handleAddTag}
                aria-label="Add tag"
                className="text-[var(--ol-accent)] hover:opacity-80"
              >
                <Plus className="h-3 w-3" />
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {(file.previewKind === 'markdown' ||
              file.previewKind === 'csv' ||
              file.previewKind === 'json') && (
              <div className="inline-flex rounded-lg border border-[var(--ol-border)] bg-[var(--ol-surface)] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setRawMode(false)}
                  className={`rounded-md px-2 py-0.5 font-semibold ${
                    !rawMode
                      ? 'bg-[var(--ol-accent)] text-white'
                      : 'text-[var(--ol-muted)] hover:text-[var(--ol-text)]'
                  }`}
                >
                  {file.previewKind === 'csv'
                    ? t.previewTable
                    : file.previewKind === 'json'
                      ? t.previewFormatted
                      : t.previewRendered}
                </button>
                <button
                  type="button"
                  onClick={() => setRawMode(true)}
                  className={`rounded-md px-2 py-0.5 font-semibold ${
                    rawMode
                      ? 'bg-[var(--ol-accent)] text-white'
                      : 'text-[var(--ol-muted)] hover:text-[var(--ol-text)]'
                  }`}
                >
                  {t.previewRaw}
                </button>
              </div>
            )}

            {file.previewKind === 'image' && (
              <div className="inline-flex items-center gap-1 rounded-lg border border-[var(--ol-border)] bg-[var(--ol-surface)] px-2 py-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setZoomPct((z) => Math.max(50, z - 25))}
                  aria-label="Zoom out"
                  className="p-0.5 text-[var(--ol-muted)] hover:text-[var(--ol-text)]"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <span className="w-10 text-center font-mono text-[var(--ol-text)]">
                  {zoomPct}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoomPct((z) => Math.min(200, z + 25))}
                  aria-label="Zoom in"
                  className="p-0.5 text-[var(--ol-muted)] hover:text-[var(--ol-text)]"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Preview Content */}
        <div className="flex-1 overflow-auto p-5">
          {file.previewKind === 'image' && file.dataUrl && (
            <div className="ol-checkerboard flex min-h-[340px] items-center justify-center overflow-auto rounded-xl border border-[var(--ol-border)] p-4">
              <img
                src={file.dataUrl}
                alt={file.name}
                style={{ width: `${zoomPct}%`, maxWidth: zoomPct === 100 ? '100%' : 'none' }}
                className="rounded-lg shadow-lg transition-all"
              />
            </div>
          )}

          {file.previewKind === 'markdown' && (
            rawMode ? (
              <pre className="overflow-x-auto rounded-xl border border-[var(--ol-border)] bg-[var(--ol-bg)] p-4 font-mono text-xs leading-relaxed text-[var(--ol-text)]">
                {file.content ?? ''}
              </pre>
            ) : (
              <div className="rounded-xl border border-[var(--ol-border)] bg-[var(--ol-surface)] p-5">
                <MarkdownViewer content={file.content ?? ''} />
              </div>
            )
          )}

          {file.previewKind === 'csv' && (
            rawMode || !parsedCsv || parsedCsv.length === 0 ? (
              <pre className="overflow-x-auto rounded-xl border border-[var(--ol-border)] bg-[var(--ol-bg)] p-4 font-mono text-xs leading-relaxed text-[var(--ol-text)]">
                {file.content ?? ''}
              </pre>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-[var(--ol-border)]">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="bg-[var(--ol-surface-subtle)]">
                    <tr>
                      <th className="w-10 border-b border-[var(--ol-border)] px-3 py-2 font-mono text-[10px] text-[var(--ol-muted)]">
                        #
                      </th>
                      {parsedCsv[0]!.map((header, idx) => (
                        <th
                          key={idx}
                          className="border-b border-[var(--ol-border)] px-3 py-2 font-semibold text-[var(--ol-text)]"
                        >
                          {header}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {parsedCsv.slice(1).map((row, rIdx) => (
                      <tr
                        key={rIdx}
                        className="border-b border-[var(--ol-border)] last:border-b-0 hover:bg-[var(--ol-surface-subtle)]/50"
                      >
                        <td className="px-3 py-2 font-mono text-[10px] text-[var(--ol-muted)]">
                          {rIdx + 1}
                        </td>
                        {row.map((cell, cIdx) => (
                          <td key={cIdx} className="px-3 py-2 text-[var(--ol-text-secondary)]">
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}

          {(file.previewKind === 'code' || file.previewKind === 'json') && (
            <div className="overflow-hidden rounded-xl border border-[var(--ol-border)] bg-[var(--ol-bg)]">
              <div className="flex items-center justify-between border-b border-[var(--ol-border)] px-3.5 py-1.5 text-[11px] text-[var(--ol-muted)]">
                <span className="font-mono uppercase">{file.ext || 'text'}</span>
                {file.previewKind === 'json' && parsedJson && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      parsedJson.valid
                        ? 'bg-[var(--ol-emerald-soft)] text-[var(--ol-emerald)]'
                        : 'bg-[var(--ol-rose-soft)] text-[var(--ol-rose)]'
                    }`}
                  >
                    {parsedJson.valid ? 'Valid JSON' : 'Raw JSON'}
                  </span>
                )}
              </div>
              <div className="overflow-x-auto p-3.5 font-mono text-xs leading-relaxed">
                {(file.previewKind === 'json' && !rawMode && parsedJson
                  ? parsedJson.formatted
                  : file.content ?? ''
                )
                  .split('\n')
                  .map((line, idx) => (
                    <div key={idx} className="flex gap-4">
                      <span className="w-8 shrink-0 select-none text-right text-[var(--ol-muted)]/60">
                        {idx + 1}
                      </span>
                      <span className="whitespace-pre text-[var(--ol-text)]">{line || ' '}</span>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {file.previewKind === 'audio' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[var(--ol-border)] bg-[var(--ol-surface-subtle)] p-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--ol-accent)] text-white">
                    <Music className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-[var(--ol-text)]">{file.name}</div>
                    <div className="text-xs text-[var(--ol-muted)]">
                      {file.mimeType} · {formatBytes(file.sizeBytes)}
                      {file.audioDurationSec
                        ? ` · ${Math.floor(file.audioDurationSec / 60)}:${String(file.audioDurationSec % 60).padStart(2, '0')}`
                        : ''}
                    </div>
                  </div>
                </div>

                {file.dataUrl ? (
                  <audio controls src={file.dataUrl} className="h-9 max-w-full" />
                ) : (
                  <button
                    type="button"
                    onClick={handlePlaySynth}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--ol-accent)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--ol-accent-hover)]"
                  >
                    {synthPlaying ? (
                      <>
                        <Square className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{t.previewStopSynth}</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{t.previewPlaySynth}</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              {!file.dataUrl && (
                <p className="text-[11px] text-[var(--ol-muted)]">{t.previewAudioNoteHint}</p>
              )}

              {file.content && (
                <pre className="whitespace-pre-wrap rounded-xl border border-[var(--ol-border)] bg-[var(--ol-bg)] p-4 font-mono text-xs leading-relaxed text-[var(--ol-text)]">
                  {file.content}
                </pre>
              )}
            </div>
          )}

          {file.previewKind === 'text' && (
            <pre className="whitespace-pre-wrap rounded-xl border border-[var(--ol-border)] bg-[var(--ol-bg)] p-4 font-mono text-xs leading-relaxed text-[var(--ol-text)]">
              {file.content ?? ''}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}
