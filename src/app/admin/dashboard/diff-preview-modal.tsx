"use client";

import React, { useMemo, useState } from "react";
import { Modal, Button, Badge, Input } from "@/app/_components/ui-components";
import { compactDiffLines } from "@/lib/json-diff";
import type { PreviewChangeResult } from "@/app/admin/actions";

export function DiffPreviewModal({
  preview,
  isCommitting,
  onClose,
  onConfirm,
  labels,
}: {
  preview: PreviewChangeResult | null;
  isCommitting: boolean;
  onClose: () => void;
  onConfirm: (commitMessage: string) => void;
  labels: {
    previewDiffTitle: string;
    commitMessageLabel: string;
    confirmCommit: string;
    validationPassed: string;
    validationFailed: string;
    noDiffChanges: string;
  };
}) {
  const [commitMessage, setCommitMessage] = useState("");
  const [showFullDiff, setShowFullDiff] = useState(false);
  const [lastPreviewKey, setLastPreviewKey] = useState("");

  const previewKey = preview
    ? `${preview.repoPath}|${preview.commitMessage}|${preview.diff?.added ?? 0}|${preview.diff?.removed ?? 0}`
    : "";

  if (preview && previewKey !== lastPreviewKey) {
    setLastPreviewKey(previewKey);
    setCommitMessage(preview.commitMessage);
    setShowFullDiff(false);
  }

  const displayedLines = useMemo(() => {
    if (!preview?.diff) return [];
    return showFullDiff ? preview.diff.lines : compactDiffLines(preview.diff.lines, 3);
  }, [preview, showFullDiff]);

  if (!preview) return null;

  const canCommit = preview.success && preview.valid && Boolean(preview.diff?.hasChanges);

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title={labels.previewDiffTitle}
      maxWidthClass="max-w-3xl"
    >
      <div className="flex flex-col gap-4">
        {/* Target Path & Mode Summary */}
        <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-xs">
          <div className="font-mono text-slate-700 dark:text-slate-200 break-all">
            <span className="font-bold text-indigo-600 dark:text-indigo-400">Target:</span> {preview.repoPath}
          </div>
          <Badge variant={preview.storageMode === "github" ? "success" : "warning"}>
            {preview.storageMode === "github" ? "GitHub Contents API" : "Local Disk Mode"}
          </Badge>
        </div>

        {/* Validation Banner */}
        {preview.valid && preview.success ? (
          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-semibold flex items-center justify-between gap-2 flex-wrap">
            <span>✅ {labels.validationPassed}</span>
            {preview.diff && (
              <span className="font-mono">
                <span className="text-emerald-600 dark:text-emerald-400">+{preview.diff.added}</span>{" "}
                <span className="text-rose-600 dark:text-rose-400">-{preview.diff.removed}</span>
              </span>
            )}
          </div>
        ) : (
          <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-700 dark:text-red-300 text-xs flex flex-col gap-1.5">
            <span className="font-bold">❌ {labels.validationFailed}</span>
            <ul className="list-disc list-inside space-y-0.5 font-mono">
              {preview.errors.map((err, i) => (
                <li key={i}>{err}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Non-blocking Warnings */}
        {preview.warnings.length > 0 && (
          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-300 text-xs flex flex-col gap-1">
            <span className="font-bold">⚠️ Peringatan (tetap boleh commit):</span>
            <ul className="list-disc list-inside space-y-0.5">
              {preview.warnings.map((warn, i) => (
                <li key={i}>{warn}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Unified Diff Viewer */}
        {preview.diff && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-600 dark:text-slate-300">
                Unified Diff ({preview.diff.lines.length} baris total)
              </span>
              {preview.diff.hasChanges && (
                <button
                  type="button"
                  onClick={() => setShowFullDiff((prev) => !prev)}
                  className="text-indigo-600 dark:text-indigo-400 font-semibold hover:underline cursor-pointer"
                >
                  {showFullDiff ? "Ringkas konteks" : "Tampilkan semua baris"}
                </button>
              )}
            </div>

            {!preview.diff.hasChanges ? (
              <div className="p-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 text-xs text-center">
                {labels.noDiffChanges}
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-950 text-slate-100 overflow-x-auto max-h-80 overflow-y-auto font-mono text-[11px] leading-5">
                {displayedLines.map((line, idx) => {
                  if (line.type === "ellipsis") {
                    return (
                      <div
                        key={`ellipsis-${idx}`}
                        className="px-3 py-1 bg-slate-900/80 text-slate-400 italic border-y border-slate-800 select-none"
                      >
                        ... {line.skipped} baris tidak berubah ...
                      </div>
                    );
                  }

                  const rowClass =
                    line.type === "add"
                      ? "bg-emerald-500/15 text-emerald-200"
                      : line.type === "remove"
                        ? "bg-rose-500/15 text-rose-200"
                        : "text-slate-300";
                  const marker = line.type === "add" ? "+" : line.type === "remove" ? "-" : " ";

                  return (
                    <div key={idx} className={`flex whitespace-pre ${rowClass}`}>
                      <span className="w-10 px-2 text-right text-slate-500 select-none shrink-0 border-r border-slate-800">
                        {line.oldLineNumber ?? ""}
                      </span>
                      <span className="w-10 px-2 text-right text-slate-500 select-none shrink-0 border-r border-slate-800">
                        {line.newLineNumber ?? ""}
                      </span>
                      <span className="w-5 text-center select-none shrink-0 font-bold">{marker}</span>
                      <span className="pr-4">{line.content}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Commit Message */}
        <Input
          label={labels.commitMessageLabel}
          value={commitMessage}
          onChange={(e) => setCommitMessage(e.target.value)}
          disabled={!canCommit || isCommitting}
          placeholder={`cms(${preview.fileName}): update config`}
        />

        {/* Actions */}
        <div className="flex flex-wrap justify-end gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
          <Button type="button" variant="ghost" onClick={onClose} disabled={isCommitting}>
            Batal
          </Button>
          <Button
            type="button"
            variant="primary"
            isLoading={isCommitting}
            disabled={!canCommit}
            onClick={() => onConfirm(commitMessage.trim() || preview.commitMessage)}
          >
            {preview.storageMode === "github" ? `🚀 ${labels.confirmCommit}` : "💾 Simpan Lokal"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
