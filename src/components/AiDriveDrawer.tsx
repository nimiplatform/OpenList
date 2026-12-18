import {
  AlertCircle,
  ArrowRight,
  Check,
  Copy,
  FileText,
  FolderInput,
  Save,
  Sparkles,
  Square,
  Tag,
  Wand2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  SLOT_DRIVE_ASSISTANT,
  streamDriveAssistantTurn,
} from '@/nimi/adapter';
import {
  buildDriveOrganizerMessages,
  buildFolderDigestMessages,
  parseOrganizationPlan,
  SAMPLE_ORGANIZER_PROMPT,
  type OrganizationPlan,
} from '@/nimi/drive-organizer';
import { I18N } from '@/openlist/i18n';
import type { AppLocale, OpenListState, VirtualNode } from '@/openlist/types';

export type AiDriveTab = 'organizer' | 'digest';

export interface AiDriveDrawerProps {
  readonly open: boolean;
  readonly initialTab?: AiDriveTab;
  readonly initialDigestFileId?: string | null;
  readonly state: OpenListState;
  readonly locale: AppLocale;
  readonly onClose: () => void;
  readonly onApplyPlan: (plan: OrganizationPlan) => void;
  readonly onSaveDigest: (fileName: string, content: string) => void;
  readonly onPreviewFile: (file: VirtualNode) => void;
  readonly registerAbortHandler: (abort: () => void) => () => void;
}

export function AiDriveDrawer({
  open,
  initialTab = 'organizer',
  initialDigestFileId = null,
  state,
  locale,
  onClose,
  onApplyPlan,
  onSaveDigest,
  onPreviewFile,
  registerAbortHandler,
}: AiDriveDrawerProps) {
  const t = I18N[locale];
  const [tab, setTab] = useState<AiDriveTab>(initialTab);

  // Tab 1: Organizer state
  const [prompt, setPrompt] = useState('');
  const [organizerBusy, setOrganizerBusy] = useState(false);
  const [organizerRaw, setOrganizerRaw] = useState('');
  const [plan, setPlan] = useState<OrganizationPlan | null>(null);
  const [planApplied, setPlanApplied] = useState(false);

  // Tab 2: Digest state
  const [selectedDigestIds, setSelectedDigestIds] = useState<string[]>([]);
  const [digestFocus, setDigestFocus] = useState('');
  const [digestBusy, setDigestBusy] = useState(false);
  const [digestOutput, setDigestOutput] = useState('');
  const [copiedDigest, setCopiedDigest] = useState(false);

  const [errorMessage, setErrorMessage] = useState('');
  const abortRef = useRef<AbortController | null>(null);

  const readableFiles = useMemo(
    () =>
      state.nodes.filter(
        (n) =>
          n.kind === 'file' &&
          (n.previewKind === 'markdown' ||
            n.previewKind === 'csv' ||
            n.previewKind === 'json' ||
            n.previewKind === 'code' ||
            n.previewKind === 'text' ||
            Boolean(n.content)),
      ),
    [state.nodes],
  );

  const fileById = useMemo(
    () => new Map(state.nodes.filter((n) => n.kind === 'file').map((n) => [n.id, n])),
    [state.nodes],
  );

  const stopActive = () => {
    abortRef.current?.abort();
    abortRef.current = null;
  };

  useEffect(() => {
    return registerAbortHandler(() => {
      stopActive();
      setOrganizerBusy(false);
      setDigestBusy(false);
    });
  }, [registerAbortHandler]);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setErrorMessage('');
    if (initialDigestFileId && readableFiles.some((f) => f.id === initialDigestFileId)) {
      setSelectedDigestIds([initialDigestFileId]);
    } else if (selectedDigestIds.length === 0 && readableFiles.length > 0) {
      setSelectedDigestIds(readableFiles.slice(0, 3).map((f) => f.id));
    }
  }, [open, initialTab, initialDigestFileId, readableFiles]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (document.activeElement?.tagName.toUpperCase() === 'NIMI-SHELL') return;
      stopActive();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const anyBusy = organizerBusy || digestBusy;

  const handleRunOrganizer = async () => {
    if (!prompt.trim()) {
      setErrorMessage(
        locale === 'zh'
          ? '请先输入搜索问题或目录整理目标。'
          : 'Please enter a file search question or organization request first.',
      );
      return;
    }

    stopActive();
    const controller = new AbortController();
    abortRef.current = controller;
    setOrganizerBusy(true);
    setErrorMessage('');
    setOrganizerRaw('');
    setPlan(null);
    setPlanApplied(false);

    const outcome = await streamDriveAssistantTurn({
      feature: 'OpenList AI Drive Organizer',
      messages: buildDriveOrganizerMessages(prompt, state),
      signal: controller.signal,
      onDelta: (_chunk, accumulated) => setOrganizerRaw(accumulated),
    });

    if (abortRef.current === controller) abortRef.current = null;
    setOrganizerBusy(false);

    if (outcome.status === 'connection-required' || outcome.status === 'canceled') {
      return;
    }
    if (outcome.status === 'failed') {
      setErrorMessage(outcome.message);
      return;
    }

    const parsed = parseOrganizationPlan(outcome.text, state);
    if (!parsed.valid || !parsed.plan) {
      setErrorMessage(parsed.errorSummary ?? 'Failed to parse AI organization plan.');
      return;
    }
    setPlan(parsed.plan);
  };

  const handleRunDigest = async () => {
    const chosen = readableFiles.filter((f) => selectedDigestIds.includes(f.id));
    if (chosen.length === 0) {
      setErrorMessage(
        locale === 'zh'
          ? '请至少选择一个 Markdown、文本、JSON 或 CSV 文件。'
          : 'Select at least one Markdown, text, JSON, or CSV file to digest.',
      );
      return;
    }

    stopActive();
    const controller = new AbortController();
    abortRef.current = controller;
    setDigestBusy(true);
    setErrorMessage('');
    setDigestOutput('');

    const outcome = await streamDriveAssistantTurn({
      feature: 'OpenList Document Digest',
      messages: buildFolderDigestMessages(chosen, digestFocus),
      signal: controller.signal,
      onDelta: (_chunk, accumulated) => setDigestOutput(accumulated),
    });

    if (abortRef.current === controller) abortRef.current = null;
    setDigestBusy(false);

    if (outcome.status === 'connection-required' || outcome.status === 'canceled') {
      return;
    }
    if (outcome.status === 'failed') {
      setErrorMessage(outcome.message);
    }
  };

  const toggleDigestFile = (id: string) => {
    setSelectedDigestIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-slate-950/45 backdrop-blur-[1px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          stopActive();
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="openlist-ai-drawer-title"
        data-testid="openlist-ai-drawer"
        className="flex h-full w-full max-w-xl flex-col border-l border-[var(--ol-border-strong)] bg-[var(--ol-surface)] shadow-2xl"
      >
        {/* Header — mounts the ONLY <nimi-model-pill slot-id="drive_assistant" /> */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--ol-border)] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[var(--ol-accent)]" aria-hidden="true" />
            <h2
              id="openlist-ai-drawer-title"
              className="text-sm font-bold text-[var(--ol-text)]"
            >
              {t.aiDrawerTitle}
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <nimi-model-pill slot-id={SLOT_DRIVE_ASSISTANT} />
            <button
              type="button"
              onClick={() => {
                stopActive();
                onClose();
              }}
              aria-label="Close AI Drive Organizer"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ol-muted)] hover:bg-[var(--ol-surface-subtle)] hover:text-[var(--ol-text)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Mode Tabs */}
        <div className="flex border-b border-[var(--ol-border)] px-4 pt-1.5">
          <button
            type="button"
            onClick={() => {
              setErrorMessage('');
              setTab('organizer');
            }}
            className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-semibold transition-colors ${
              tab === 'organizer'
                ? 'border-[var(--ol-accent)] text-[var(--ol-accent)]'
                : 'border-transparent text-[var(--ol-muted)] hover:text-[var(--ol-text)]'
            }`}
          >
            <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.aiTabOrganizer}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setErrorMessage('');
              setTab('digest');
            }}
            className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-semibold transition-colors ${
              tab === 'digest'
                ? 'border-[var(--ol-accent)] text-[var(--ol-accent)]'
                : 'border-transparent text-[var(--ol-muted)] hover:text-[var(--ol-text)]'
            }`}
          >
            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.aiTabDigest}</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 text-xs">
          {/* In-product AI notice */}
          <div className="rounded-xl border border-[var(--ol-accent)]/25 bg-[var(--ol-accent-soft)]/60 px-3.5 py-2.5 text-[11px] leading-relaxed text-[var(--ol-text-secondary)]">
            {t.aiNotice}
          </div>

          {errorMessage && (
            <div
              data-testid="openlist-ai-error"
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-[var(--ol-rose)]/35 bg-[var(--ol-rose-soft)] px-3.5 py-2.5 text-xs text-[var(--ol-rose)]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          )}

          {tab === 'organizer' ? (
            <div className="space-y-4">
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label
                    htmlFor="openlist-ai-input"
                    className="font-semibold text-[var(--ol-text)]"
                  >
                    {t.aiPromptLabel}
                  </label>
                  <button
                    type="button"
                    data-testid="openlist-ai-sample-btn"
                    onClick={() => {
                      setPrompt(SAMPLE_ORGANIZER_PROMPT);
                      setErrorMessage('');
                    }}
                    className="rounded-md bg-[var(--ol-surface-subtle)] px-2 py-1 text-[11px] font-semibold text-[var(--ol-accent)] hover:bg-[var(--ol-accent-soft)]"
                  >
                    {t.aiSampleBtn}
                  </button>
                </div>

                <textarea
                  id="openlist-ai-input"
                  data-testid="openlist-ai-input"
                  rows={4}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder={t.aiPromptPlaceholder}
                  className="w-full rounded-xl border border-[var(--ol-border-strong)] bg-[var(--ol-bg)] p-3 text-xs leading-relaxed text-[var(--ol-text)] outline-none placeholder:text-[var(--ol-muted)] focus:border-[var(--ol-accent)]"
                />

                <div className="mt-2.5 flex items-center justify-end gap-2">
                  {organizerBusy && (
                    <button
                      type="button"
                      onClick={stopActive}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--ol-border-strong)] px-3 py-2 text-xs font-semibold text-[var(--ol-text-secondary)] hover:bg-[var(--ol-surface-subtle)]"
                    >
                      <Square className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t.aiStopBtn}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="openlist-ai-run-btn"
                    disabled={anyBusy}
                    onClick={() => void handleRunOrganizer()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--ol-accent)] px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[var(--ol-accent-hover)] disabled:opacity-50"
                  >
                    <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t.aiRunBtn}</span>
                  </button>
                </div>
              </div>

              {/* Live streaming output while running */}
              {organizerBusy && organizerRaw && (
                <div className="rounded-xl border border-[var(--ol-border)] bg-[var(--ol-bg)] p-3">
                  <pre className="max-h-48 overflow-auto whitespace-pre-wrap font-mono text-[11px] text-[var(--ol-text-secondary)]">
                    {organizerRaw}
                  </pre>
                </div>
              )}

              {/* Structured Grounded Plan Preview */}
              {plan && (
                <div className="space-y-3 rounded-2xl border border-[var(--ol-border-strong)] bg-[var(--ol-surface-subtle)]/50 p-4">
                  <p className="text-xs leading-relaxed font-medium text-[var(--ol-text)]">
                    {plan.summary}
                  </p>

                  {plan.matchedFileIds.length > 0 && (
                    <div>
                      <h3 className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--ol-muted)]">
                        {t.aiMatchedFiles} ({plan.matchedFileIds.length})
                      </h3>
                      <div className="flex flex-wrap gap-1.5">
                        {plan.matchedFileIds.map((id) => {
                          const file = fileById.get(id);
                          if (!file) return null;
                          return (
                            <button
                              key={id}
                              type="button"
                              onClick={() => onPreviewFile(file)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[var(--ol-border)] bg-[var(--ol-surface)] px-2 py-1 font-mono text-[11px] text-[var(--ol-accent)] hover:border-[var(--ol-accent)]"
                            >
                              <FileText className="h-3 w-3" aria-hidden="true" />
                              <span>{file.name}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {plan.moves.length > 0 && (
                    <div>
                      <h3 className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--ol-muted)]">
                        <FolderInput className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {t.aiProposedMoves} ({plan.moves.length})
                        </span>
                      </h3>
                      <div className="space-y-1.5">
                        {plan.moves.map((m) => {
                          const file = fileById.get(m.fileId);
                          return (
                            <div
                              key={m.fileId}
                              className="rounded-xl border border-[var(--ol-border)] bg-[var(--ol-surface)] p-2.5"
                            >
                              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                                <span className="font-semibold text-[var(--ol-text)]">
                                  {file?.path ?? m.fileId}
                                </span>
                                <ArrowRight
                                  className="h-3 w-3 text-[var(--ol-accent)]"
                                  aria-hidden="true"
                                />
                                <span className="font-semibold text-[var(--ol-emerald)]">
                                  {m.targetFolderPath}
                                </span>
                              </div>
                              <p className="mt-1 text-[11px] text-[var(--ol-muted)]">{m.reason}</p>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {plan.tagUpdates.length > 0 && (
                    <div>
                      <h3 className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--ol-muted)]">
                        <Tag className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {t.aiProposedTags} ({plan.tagUpdates.length})
                        </span>
                      </h3>
                      <div className="space-y-1">
                        {plan.tagUpdates.map((tu) => {
                          const file = fileById.get(tu.fileId);
                          return (
                            <div
                              key={tu.fileId}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--ol-border)] bg-[var(--ol-surface)] px-2.5 py-1.5"
                            >
                              <span className="font-mono text-[11px] text-[var(--ol-text)]">
                                {file?.name ?? tu.fileId}
                              </span>
                              <div className="flex flex-wrap gap-1">
                                {tu.addTags.map((tag) => (
                                  <span
                                    key={tag}
                                    className="rounded-full bg-[var(--ol-accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--ol-accent)]"
                                  >
                                    +{tag}
                                  </span>
                                ))}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {plan.summaryDocument && (
                    <div>
                      <h3 className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--ol-muted)]">
                        {t.aiSummaryDocPreview}
                      </h3>
                      <div className="rounded-xl border border-[var(--ol-border)] bg-[var(--ol-surface)] p-3">
                        <div className="mb-1.5 font-mono text-[11px] font-semibold text-[var(--ol-accent)]">
                          {plan.summaryDocument.folderPath}/{plan.summaryDocument.fileName}
                        </div>
                        <pre className="max-h-36 overflow-auto whitespace-pre-wrap font-mono text-[11px] text-[var(--ol-text-secondary)]">
                          {plan.summaryDocument.content}
                        </pre>
                      </div>
                    </div>
                  )}

                  {(plan.moves.length > 0 ||
                    plan.tagUpdates.length > 0 ||
                    plan.summaryDocument !== null) && (
                    <button
                      type="button"
                      data-testid="openlist-ai-apply-btn"
                      disabled={planApplied}
                      onClick={() => {
                        onApplyPlan(plan);
                        setPlanApplied(true);
                      }}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--ol-emerald)] px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:opacity-95 disabled:opacity-60"
                    >
                      <Check className="h-4 w-4" aria-hidden="true" />
                      <span>{planApplied ? t.aiAppliedDone : t.aiApplyBtn}</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : (
            /* Tab 2: Active File / Folder Digest */
            <div className="space-y-4">
              <div>
                <div className="mb-1.5 font-semibold text-[var(--ol-text)]">
                  {t.aiDigestSelectFiles} ({selectedDigestIds.length})
                </div>
                <div className="max-h-48 space-y-1 overflow-y-auto rounded-xl border border-[var(--ol-border)] bg-[var(--ol-bg)] p-2">
                  {readableFiles.map((file) => {
                    const checked = selectedDigestIds.includes(file.id);
                    return (
                      <label
                        key={file.id}
                        className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 transition-colors ${
                          checked
                            ? 'bg-[var(--ol-accent-soft)]/70'
                            : 'hover:bg-[var(--ol-surface-subtle)]'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleDigestFile(file.id)}
                            className="h-3.5 w-3.5 accent-[var(--ol-accent)]"
                          />
                          <span className="truncate font-mono text-[11px] text-[var(--ol-text)]">
                            {file.path}
                          </span>
                        </span>
                        <span className="shrink-0 rounded bg-[var(--ol-surface)] px-1.5 py-0.5 font-mono text-[10px] uppercase text-[var(--ol-muted)]">
                          {file.ext}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="mb-1 block font-semibold text-[var(--ol-text)]">
                  {t.aiDigestFocusLabel}
                </label>
                <input
                  type="text"
                  value={digestFocus}
                  onChange={(e) => setDigestFocus(e.target.value)}
                  placeholder={t.aiDigestFocusPlaceholder}
                  className="w-full rounded-xl border border-[var(--ol-border-strong)] bg-[var(--ol-bg)] px-3 py-2 text-xs text-[var(--ol-text)] outline-none focus:border-[var(--ol-accent)]"
                />
              </div>

              <div className="flex justify-end gap-2">
                {digestBusy && (
                  <button
                    type="button"
                    onClick={stopActive}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--ol-border-strong)] px-3 py-2 text-xs font-semibold text-[var(--ol-text-secondary)]"
                  >
                    <Square className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t.aiStopBtn}</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={anyBusy}
                  onClick={() => void handleRunDigest()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--ol-accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--ol-accent-hover)] disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t.aiDigestRunBtn}</span>
                </button>
              </div>

              {digestOutput && (
                <div className="space-y-3 rounded-2xl border border-[var(--ol-border-strong)] bg-[var(--ol-bg)] p-4">
                  <pre className="max-h-72 overflow-auto whitespace-pre-wrap font-sans text-xs leading-relaxed text-[var(--ol-text)]">
                    {digestOutput}
                  </pre>

                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--ol-border)] pt-3">
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(digestOutput).catch(() => {});
                        setCopiedDigest(true);
                        window.setTimeout(() => setCopiedDigest(false), 1600);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--ol-border)] bg-[var(--ol-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--ol-text-secondary)] hover:bg-[var(--ol-surface-subtle)]"
                    >
                      {copiedDigest ? (
                        <Check className="h-3.5 w-3.5 text-[var(--ol-emerald)]" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>{t.aiDigestCopyBtn}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const stamp = new Date().toISOString().slice(0, 10);
                        onSaveDigest(`folder-digest-${stamp}.md`, digestOutput);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--ol-emerald)] px-3.5 py-1.5 text-xs font-semibold text-white hover:opacity-95"
                    >
                      <Save className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t.aiDigestSaveBtn}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
