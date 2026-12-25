"use client";

import React, { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MusicItem, ToggleItem, MonetizeConfig, ProjectFolder } from "@/lib/lo-cms";
import { formatLoJson, type LoDataFileName } from "@/lib/lo-schema";
import { GlassCard, Badge, Button, Input, Modal, Toast } from "@/app/_components/ui-components";
import { getFolderDisplayName, resolveMd5 } from "@/lib/md5-map";
import {
  logoutAdminAction,
  previewJsonChangeAction,
  commitJsonChangeAction,
  createFolderAction,
  type PreviewChangeResult,
} from "@/app/admin/actions";
import { DiffPreviewModal } from "./diff-preview-modal";
import { MonetizeEditor } from "./monetize-editor";

interface StorageInfo {
  mode: "github" | "local";
  repoFullName: string;
  branch: string;
}

interface DictCms {
  musicTitle: string;
  toggleTitle: string;
  monetizeTitle: string;
  musicTab: string;
  toggleTab: string;
  monetizeTab: string;
  fieldTitle: string;
  fieldUrl: string;
  fieldBaseUrl: string;
  fieldKey: string;
  fieldState: string;
  fieldValue: string;
  githubStatus: string;
  lastCommit: string;
  confirmDelete: string;
  confirmDeleteDesc: string;
  storageGithub: string;
  storageLocal: string;
  previewDiffTitle: string;
  commitMessageLabel: string;
  confirmCommit: string;
  validationPassed: string;
  validationFailed: string;
  noDiffChanges: string;
}

export function DashboardClient({
  musicList,
  toggleList,
  monetizeConfig,
  projectFolders = [],
  currentFolder = "",
  storageInfo,
  dictCms,
}: {
  musicList: MusicItem[];
  toggleList: ToggleItem[];
  monetizeConfig: MonetizeConfig | null;
  projectFolders?: ProjectFolder[];
  currentFolder?: string;
  storageInfo: StorageInfo;
  dictCms: DictCms;
}) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<"music" | "toggle" | "monetize">("music");
  const [searchQuery, setSearchQuery] = useState("");
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [toastType, setToastType] = useState<"success" | "error">("success");
  const [lastCommitInfo, setLastCommitInfo] = useState<{
    hash: string;
    url?: string;
    pushed: boolean;
  } | null>(null);
  const [isPending, startTransition] = useTransition();

  // Shared Diff Preview & Commit state
  const [previewState, setPreviewState] = useState<PreviewChangeResult | null>(null);

  // Modals
  const [isAddMusicOpen, setIsAddMusicOpen] = useState(false);
  const [editingMusic, setEditingMusic] = useState<MusicItem | null>(null);
  const [deletingMusic, setDeletingMusic] = useState<MusicItem | null>(null);

  const [isAddToggleOpen, setIsAddToggleOpen] = useState(false);
  const [editingToggle, setEditingToggle] = useState<ToggleItem | null>(null);
  const [deletingToggle, setDeletingToggle] = useState<ToggleItem | null>(null);

  const [isAddFolderOpen, setIsAddFolderOpen] = useState(false);
  const [selectedTopChoice, setSelectedTopChoice] = useState<string>("");
  const [customTopName, setCustomTopName] = useState<string>("");
  const [gameInputName, setGameInputName] = useState<string>("");

  const [musicPage, setMusicPage] = useState(1);
  const [togglePage, setTogglePage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);

  const showToast = (msg: string, type: "success" | "error" = "success") => {
    setToastMessage(msg);
    setToastType(type);
  };

  const requestPreview = (fileName: LoDataFileName, proposedJson: string, commitMessage: string, onSuccessClose?: () => void) => {
    startTransition(async () => {
      const preview = await previewJsonChangeAction({
        relativeFolder: currentFolder,
        fileName,
        proposedJson,
        commitMessage,
      });

      if (!preview.success) {
        showToast(preview.errors.join("; ") || "Gagal membuat preview diff.", "error");
        return;
      }

      if (onSuccessClose) onSuccessClose();
      setPreviewState(preview);
    });
  };

  const handleConfirmCommit = (commitMessage: string) => {
    if (!previewState || !previewState.valid) return;

    startTransition(async () => {
      const res = await commitJsonChangeAction({
        relativeFolder: previewState.relativeFolder,
        fileName: previewState.fileName,
        jsonString: previewState.afterJson,
        commitMessage,
        expectedSha: previewState.baseSha,
      });

      showToast(res.message, res.success ? "success" : "error");
      if (res.success) {
        setLastCommitInfo({
          hash: res.commitHash,
          url: res.commitUrl,
          pushed: res.pushed,
        });
        setPreviewState(null);
        router.refresh();
      }
    });
  };

  const handleCreateFolder = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const finalTopName = selectedTopChoice === "__NEW__" ? customTopName : selectedTopChoice;
    formData.set("topFolderName", finalTopName);

    startTransition(async () => {
      const res = await createFolderAction(formData);
      showToast(res.message, res.success ? "success" : "error");
      if (res.success) {
        setIsAddFolderOpen(false);
        setCustomTopName("");
        setGameInputName("");
        if (res.relativePath) {
          router.push(`/admin/dashboard?folder=${encodeURIComponent(res.relativePath)}`);
        }
      }
    });
  };

  const handleFolderChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    router.push(`/admin/dashboard?folder=${encodeURIComponent(e.target.value)}`);
  };

  const handleItemsPerPageChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setItemsPerPage(Number(e.target.value));
    setMusicPage(1);
    setTogglePage(1);
  };

  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSearchQuery(e.target.value);
    setMusicPage(1);
    setTogglePage(1);
  };

  // Raw Music list builder
  const toRawMusic = () =>
    musicList.map((m) => ({
      base_url: m.base_url,
      music_title: m.music_title,
      music_url: m.music_url,
    }));

  const handleCreateMusic = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const music_title = ((formData.get("music_title") as string) || "").trim();
    const music_url = ((formData.get("music_url") as string) || "").trim();
    const base_url = ((formData.get("base_url") as string) || "").trim();

    const next = [{ base_url, music_title, music_url }, ...toRawMusic()];
    requestPreview(
      "music.json",
      formatLoJson(next),
      `cms(music.json): CREATE '${music_title}'`,
      () => setIsAddMusicOpen(false)
    );
  };

  const handleUpdateMusic = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!editingMusic) return;
    const formData = new FormData(e.currentTarget);
    const music_title = ((formData.get("music_title") as string) || "").trim();
    const music_url = ((formData.get("music_url") as string) || "").trim();
    const base_url = ((formData.get("base_url") as string) || "").trim();

    const next = toRawMusic();
    const idx = editingMusic.id - 1;
    if (idx < 0 || idx >= next.length) return;
    next[idx] = { base_url, music_title, music_url };

    requestPreview(
      "music.json",
      formatLoJson(next),
      `cms(music.json): UPDATE '${music_title}'`,
      () => setEditingMusic(null)
    );
  };

  const handleDeleteMusic = (item: MusicItem) => {
    const next = toRawMusic();
    const idx = item.id - 1;
    if (idx < 0 || idx >= next.length) return;
    next.splice(idx, 1);

    requestPreview(
      "music.json",
      formatLoJson(next),
      `cms(music.json): DELETE '${item.music_title}'`,
      () => setDeletingMusic(null)
    );
  };

  // Raw Toggle list builder
  const toRawToggle = () =>
    toggleList.map((t) => ({
      key: t.key,
      state: t.state,
      value: t.value,
    }));

  const handleCreateToggle = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const key = ((formData.get("key") as string) || "").trim();
    const state = formData.get("state") === "true";
    const value = (formData.get("value") as string) ?? "";

    const next = [{ key, state, value }, ...toRawToggle()];
    requestPreview(
      "toggle.json",
      formatLoJson(next),
      `cms(toggle.json): CREATE '${key}'`,
      () => setIsAddToggleOpen(false)
    );
  };

  const handleUpdateToggle = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!editingToggle) return;
    const formData = new FormData(e.currentTarget);
    const key = ((formData.get("key") as string) || "").trim();
    const state = formData.get("state") === "true";
    const value = (formData.get("value") as string) ?? "";

    const next = toRawToggle();
    const idx = editingToggle.id - 1;
    if (idx < 0 || idx >= next.length) return;
    next[idx] = { key, state, value };

    requestPreview(
      "toggle.json",
      formatLoJson(next),
      `cms(toggle.json): UPDATE '${key}'`,
      () => setEditingToggle(null)
    );
  };

  const handleDeleteToggle = (item: ToggleItem) => {
    const next = toRawToggle();
    const idx = item.id - 1;
    if (idx < 0 || idx >= next.length) return;
    next.splice(idx, 1);

    requestPreview(
      "toggle.json",
      formatLoJson(next),
      `cms(toggle.json): DELETE '${item.key}'`,
      () => setDeletingToggle(null)
    );
  };

  const filteredMusic = musicList.filter(
    (m) =>
      m.music_title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      m.obfuscatedId.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const filteredToggles = toggleList.filter(
    (t) =>
      t.key.toLowerCase().includes(searchQuery.toLowerCase()) ||
      t.value.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const totalMusicPages = Math.ceil(filteredMusic.length / itemsPerPage) || 1;
  const paginatedMusic = filteredMusic.slice((musicPage - 1) * itemsPerPage, musicPage * itemsPerPage);

  const totalTogglePages = Math.ceil(filteredToggles.length / itemsPerPage) || 1;
  const paginatedToggles = filteredToggles.slice((togglePage - 1) * itemsPerPage, togglePage * itemsPerPage);

  const groupedFolders = projectFolders.reduce((acc, folder) => {
    const key = folder.topFolderHash || "default";
    if (!acc[key]) acc[key] = [];
    acc[key].push(folder);
    return acc;
  }, {} as Record<string, ProjectFolder[]>);

  return (
    <div className="w-full flex flex-col gap-6">
      {toastMessage && (
        <Toast message={toastMessage} type={toastType} onClose={() => setToastMessage(null)} />
      )}

      {/* Last Commit Status Banner */}
      {lastCommitInfo && (
        <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-800 dark:text-emerald-200 text-xs flex flex-wrap items-center justify-between gap-2">
          <span>
            {lastCommitInfo.pushed ? "✅ Commit berhasil dipush ke GitHub:" : "💾 Disimpan ke disk lokal:"}{" "}
            <code className="font-mono font-bold">{lastCommitInfo.hash}</code>
          </span>
          {lastCommitInfo.url && (
            <a
              href={lastCommitInfo.url}
              target="_blank"
              rel="noreferrer"
              className="font-semibold underline hover:text-emerald-600 dark:hover:text-emerald-100"
            >
              Lihat commit di GitHub ↗
            </a>
          )}
        </div>
      )}

      {/* Unified Project Folder & Storage Status Control Bar */}
      <GlassCard className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 bg-gradient-to-r from-slate-900 via-indigo-950/90 to-slate-900 text-white border border-indigo-500/30 p-5 shadow-xl">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="relative w-11 h-11 rounded-xl bg-indigo-500/20 text-indigo-400 border border-indigo-500/30 flex items-center justify-center text-xl font-bold shrink-0">
            📂
            <span className="absolute -bottom-1 -right-1 text-xs bg-slate-900 border border-indigo-500/40 rounded-full w-5 h-5 flex items-center justify-center shadow">
              {storageInfo.mode === "github" ? "🐙" : "💾"}
            </span>
          </div>
          <div className="flex flex-col gap-1 min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="font-extrabold text-base text-slate-100">
                Pilih Proyek / Folder Data
              </span>
              <Badge variant={storageInfo.mode === "github" ? "success" : "warning"} className="text-xs py-0.5 px-2.5">
                {storageInfo.mode === "github" ? `✓ ${dictCms.storageGithub}` : `⚠ ${dictCms.storageLocal}`}
              </Badge>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-300 font-mono truncate flex-wrap">
              <span className={storageInfo.mode === "github" ? "text-emerald-400 font-semibold" : "text-amber-300 font-semibold"}>
                {storageInfo.mode === "github"
                  ? `${storageInfo.repoFullName}@${storageInfo.branch}`
                  : "Set GITHUB_TOKEN untuk push ke Vercel/GitHub"}
              </span>
              <span className="text-slate-500">•</span>
              <span className="truncate">
                Target:{" "}
                <code className="text-indigo-300 font-bold bg-indigo-950/80 px-1.5 py-0.5 rounded border border-indigo-500/30">
                  src/data/lo/{getFolderDisplayName(currentFolder)}
                </code>
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full lg:w-auto shrink-0">
          {projectFolders.length > 0 && (
            <div className="w-full sm:w-72 md:w-80">
              <select
                value={currentFolder}
                onChange={handleFolderChange}
                className="w-full h-11 px-4 rounded-xl border border-indigo-500/50 bg-slate-900/95 text-slate-100 font-mono text-xs font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer shadow-md"
              >
                {Object.entries(groupedFolders).map(([topHash, folders], idx) => {
                  const topName = resolveMd5(topHash);
                  const topLabel = topName !== topHash ? topName : `${topHash.slice(0, 10)}...`;
                  return (
                    <optgroup
                      key={topHash}
                      label={`📦 Folder Utama #${idx + 1}: ${topLabel} (${folders.length} Game)`}
                    >
                      {folders.map((f) => (
                        <option key={f.id} value={f.relativePath}>
                          🎮 {f.gameName} ({f.gameFolderHash.slice(0, 6)}...)
                        </option>
                      ))}
                    </optgroup>
                  );
                })}
              </select>
            </div>
          )}

          <Link
            href={`/admin/preview?folder=${encodeURIComponent(currentFolder)}`}
            className="w-full sm:w-auto h-11 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-semibold text-xs transition-colors flex items-center justify-center gap-1.5 shrink-0 whitespace-nowrap"
          >
            <span>👁️</span>
            <span>Preview</span>
          </Link>

          <button
            type="button"
            onClick={() => {
              const firstTop = Object.keys(groupedFolders)[0]
                ? resolveMd5(Object.keys(groupedFolders)[0])
                : "__NEW__";
              setSelectedTopChoice(firstTop);
              setIsAddFolderOpen(true);
            }}
            className="w-full sm:w-auto h-11 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs transition-all cursor-pointer flex items-center justify-center gap-1.5 shadow-md shadow-indigo-500/20 shrink-0 whitespace-nowrap"
          >
            <span>📂</span>
            <span>Tambah Folder</span>
          </button>

          <form action={logoutAdminAction} className="shrink-0">
            <button
              type="submit"
              className="w-full sm:w-auto h-11 px-4 rounded-xl bg-red-500/20 hover:bg-red-500/30 text-red-300 border border-red-500/30 font-semibold text-xs transition-colors cursor-pointer flex items-center justify-center gap-1.5 shadow-sm whitespace-nowrap"
            >
              <span>🚪</span>
              <span>Logout</span>
            </button>
          </form>
        </div>
      </GlassCard>

      {/* Tab Header & Control Bar */}
      <div className="flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-4 bg-slate-100 dark:bg-slate-900/80 p-2.5 rounded-2xl border border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2 overflow-x-auto">
          <button
            onClick={() => setActiveTab("music")}
            className={`px-4 py-2.5 rounded-xl text-sm font-bold transition-all cursor-pointer whitespace-nowrap ${
              activeTab === "music"
                ? "bg-indigo-600 text-white shadow-md shadow-indigo-500/20"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
            }`}
          >
            🎵 {dictCms.musicTab} ({musicList.length})
          </button>
          <button
            onClick={() => setActiveTab("toggle")}
            className={`px-4 py-2.5 rounded-xl text-sm font-bold transition-all cursor-pointer whitespace-nowrap ${
              activeTab === "toggle"
                ? "bg-indigo-600 text-white shadow-md shadow-indigo-500/20"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
            }`}
          >
            🎛️ {dictCms.toggleTab} ({toggleList.length})
          </button>
          <button
            onClick={() => setActiveTab("monetize")}
            className={`px-4 py-2.5 rounded-xl text-sm font-bold transition-all cursor-pointer whitespace-nowrap ${
              activeTab === "monetize"
                ? "bg-indigo-600 text-white shadow-md shadow-indigo-500/20"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
            }`}
          >
            💰 {dictCms.monetizeTab}
          </button>
        </div>

        {activeTab !== "monetize" && (
          <div className="flex items-center gap-3 shrink-0">
            <Input
              placeholder="Cari record..."
              value={searchQuery}
              onChange={handleSearchChange}
              className="h-10 text-xs w-full sm:w-56"
            />

            {activeTab === "music" && (
              <Button size="sm" className="whitespace-nowrap shrink-0 px-4" onClick={() => setIsAddMusicOpen(true)}>
                ➕ Tambah Musik
              </Button>
            )}

            {activeTab === "toggle" && (
              <Button size="sm" className="whitespace-nowrap shrink-0 px-4" onClick={() => setIsAddToggleOpen(true)}>
                ➕ Tambah Toggle
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Tab 1: Music CRUD Table */}
      {activeTab === "music" && (
        <GlassCard className="flex flex-col gap-4 overflow-hidden p-0 sm:p-6">
          <div className="px-4 pt-4 sm:p-0 flex justify-between items-center gap-2 flex-wrap">
            <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">{dictCms.musicTitle}</h3>
            <Badge variant="purple">Proyek: {getFolderDisplayName(currentFolder)}</Badge>
          </div>

          <div className="overflow-x-auto w-full">
            <table className="w-full text-left text-sm border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 text-xs uppercase font-bold tracking-wider">
                  <th className="py-3 px-4">Sqids ID</th>
                  <th className="py-3 px-4">{dictCms.fieldTitle}</th>
                  <th className="py-3 px-4">{dictCms.fieldUrl}</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/50 dark:divide-slate-800/50">
                {paginatedMusic.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-100/50 dark:hover:bg-slate-900/50 transition-colors">
                    <td className="py-3 px-4 font-mono font-bold text-indigo-600 dark:text-indigo-400">
                      #{item.obfuscatedId}
                    </td>
                    <td className="py-3 px-4 font-semibold text-slate-900 dark:text-slate-100">
                      {item.music_title.replace(/_/g, " ")}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-500">{item.music_url}</td>
                    <td className="py-3 px-4 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          onClick={() => setEditingMusic(item)}
                          className="px-2.5 py-1.5 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 font-semibold text-xs hover:bg-amber-500/20 transition-colors cursor-pointer"
                        >
                          ✏️ Edit
                        </button>
                        <button
                          onClick={() => setDeletingMusic(item)}
                          className="px-2.5 py-1.5 rounded-lg bg-red-500/10 text-red-600 dark:text-red-400 font-semibold text-xs hover:bg-red-500/20 transition-colors cursor-pointer"
                        >
                          🗑️ Hapus
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col sm:flex-row justify-between items-center gap-4 px-4 py-3 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500">
            <div className="flex items-center gap-3">
              <span>
                Menampilkan {filteredMusic.length === 0 ? 0 : (musicPage - 1) * itemsPerPage + 1} -{" "}
                {Math.min(musicPage * itemsPerPage, filteredMusic.length)} dari {filteredMusic.length} musik
              </span>
              <div className="flex items-center gap-1.5 font-medium">
                <span>• Tampilkan:</span>
                <select
                  value={itemsPerPage}
                  onChange={handleItemsPerPageChange}
                  className="h-7 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs font-semibold focus:outline-none cursor-pointer"
                >
                  <option value={10}>10</option>
                  <option value={20}>20</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                </select>
                <span>/ hal</span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="ghost"
                disabled={musicPage <= 1}
                onClick={() => setMusicPage((prev) => Math.max(prev - 1, 1))}
              >
                ⬅️ Sebelumnya
              </Button>
              <span className="font-bold text-slate-700 dark:text-slate-300">
                Halaman {musicPage} dari {totalMusicPages}
              </span>
              <Button
                size="sm"
                variant="ghost"
                disabled={musicPage >= totalMusicPages}
                onClick={() => setMusicPage((prev) => Math.min(prev + 1, totalMusicPages))}
              >
                Selanjutnya ➡️
              </Button>
            </div>
          </div>
        </GlassCard>
      )}

      {/* Tab 2: Toggle CRUD Table */}
      {activeTab === "toggle" && (
        <GlassCard className="flex flex-col gap-4 overflow-hidden p-0 sm:p-6">
          <div className="px-4 pt-4 sm:p-0 flex justify-between items-center gap-2 flex-wrap">
            <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">{dictCms.toggleTitle}</h3>
            <Badge variant="purple">Proyek: {getFolderDisplayName(currentFolder)}</Badge>
          </div>

          <div className="overflow-x-auto w-full">
            <table className="w-full text-left text-sm border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 text-xs uppercase font-bold tracking-wider">
                  <th className="py-3 px-4">Sqids ID</th>
                  <th className="py-3 px-4">{dictCms.fieldKey}</th>
                  <th className="py-3 px-4">{dictCms.fieldState}</th>
                  <th className="py-3 px-4">{dictCms.fieldValue}</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/50 dark:divide-slate-800/50">
                {paginatedToggles.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-100/50 dark:hover:bg-slate-900/50 transition-colors">
                    <td className="py-3 px-4 font-mono font-bold text-indigo-600 dark:text-indigo-400">
                      #{item.obfuscatedId}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {item.key}
                    </td>
                    <td className="py-3 px-4">
                      <Badge variant={item.state ? "success" : "danger"}>{item.state ? "ON" : "OFF"}</Badge>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-500">{item.value}</td>
                    <td className="py-3 px-4 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          onClick={() => setEditingToggle(item)}
                          className="px-2.5 py-1.5 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 font-semibold text-xs hover:bg-amber-500/20 transition-colors cursor-pointer"
                        >
                          ✏️ Edit
                        </button>
                        <button
                          onClick={() => setDeletingToggle(item)}
                          className="px-2.5 py-1.5 rounded-lg bg-red-500/10 text-red-600 dark:text-red-400 font-semibold text-xs hover:bg-red-500/20 transition-colors cursor-pointer"
                        >
                          🗑️ Hapus
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col sm:flex-row justify-between items-center gap-4 px-4 py-3 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500">
            <div className="flex items-center gap-3">
              <span>
                Menampilkan {filteredToggles.length === 0 ? 0 : (togglePage - 1) * itemsPerPage + 1} -{" "}
                {Math.min(togglePage * itemsPerPage, filteredToggles.length)} dari {filteredToggles.length} toggle
              </span>
              <div className="flex items-center gap-1.5 font-medium">
                <span>• Tampilkan:</span>
                <select
                  value={itemsPerPage}
                  onChange={handleItemsPerPageChange}
                  className="h-7 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs font-semibold focus:outline-none cursor-pointer"
                >
                  <option value={10}>10</option>
                  <option value={20}>20</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                </select>
                <span>/ hal</span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="ghost"
                disabled={togglePage <= 1}
                onClick={() => setTogglePage((prev) => Math.max(prev - 1, 1))}
              >
                ⬅️ Sebelumnya
              </Button>
              <span className="font-bold text-slate-700 dark:text-slate-300">
                Halaman {togglePage} dari {totalTogglePages}
              </span>
              <Button
                size="sm"
                variant="ghost"
                disabled={togglePage >= totalTogglePages}
                onClick={() => setTogglePage((prev) => Math.min(prev + 1, totalTogglePages))}
              >
                Selanjutnya ➡️
              </Button>
            </div>
          </div>
        </GlassCard>
      )}

      {/* Tab 3: Monetize Editable Form & Raw JSON */}
      {activeTab === "monetize" && (
        <MonetizeEditor
          initialConfig={monetizeConfig}
          folderLabel={getFolderDisplayName(currentFolder)}
          title={dictCms.monetizeTitle}
          isPending={isPending}
          onRequestPreview={(proposedJson, commitMessage) =>
            requestPreview("monetize-apps.json", proposedJson, commitMessage)
          }
        />
      )}

      {/* Shared Diff Preview & Validation Modal */}
      <DiffPreviewModal
        preview={previewState}
        isCommitting={isPending}
        onClose={() => setPreviewState(null)}
        onConfirm={handleConfirmCommit}
        labels={{
          previewDiffTitle: dictCms.previewDiffTitle,
          commitMessageLabel: dictCms.commitMessageLabel,
          confirmCommit: dictCms.confirmCommit,
          validationPassed: dictCms.validationPassed,
          validationFailed: dictCms.validationFailed,
          noDiffChanges: dictCms.noDiffChanges,
        }}
      />

      {/* MODAL 1: Add Music */}
      <Modal isOpen={isAddMusicOpen} onClose={() => setIsAddMusicOpen(false)} title="Tambah Track Musik Baru">
        <form onSubmit={handleCreateMusic} className="flex flex-col gap-4">
          <Input name="music_title" label="Judul Musik (misal: butter_smooth)" required placeholder="hype_boy" />
          <Input name="music_url" label="Nama File MP3 (misal: hype_boy.mp3)" required placeholder="hype_boy.mp3" />
          <Input
            name="base_url"
            label="Base Path"
            defaultValue="/kpop-s01-music-bank-remote-data-source/src/main/api/v1/music/vol/01/"
            required
          />
          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="ghost" onClick={() => setIsAddMusicOpen(false)}>
              Batal
            </Button>
            <Button type="submit" isLoading={isPending}>
              🔍 Preview Diff
            </Button>
          </div>
        </form>
      </Modal>

      {/* MODAL 2: Edit Music */}
      <Modal isOpen={!!editingMusic} onClose={() => setEditingMusic(null)} title="Ubah Track Musik">
        {editingMusic && (
          <form onSubmit={handleUpdateMusic} className="flex flex-col gap-4">
            <Input name="music_title" label="Judul Musik" defaultValue={editingMusic.music_title} required />
            <Input name="music_url" label="Nama File MP3" defaultValue={editingMusic.music_url} required />
            <Input name="base_url" label="Base Path" defaultValue={editingMusic.base_url} required />
            <div className="flex justify-end gap-3 pt-2">
              <Button type="button" variant="ghost" onClick={() => setEditingMusic(null)}>
                Batal
              </Button>
              <Button type="submit" isLoading={isPending}>
                🔍 Preview Diff
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* MODAL 3: Confirm Delete Music */}
      <Modal isOpen={!!deletingMusic} onClose={() => setDeletingMusic(null)} title="Konfirmasi Hapus Musik">
        {deletingMusic && (
          <div className="flex flex-col gap-4">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {dictCms.confirmDeleteDesc} Record: <code className="font-mono font-bold">{deletingMusic.music_title}</code>
            </p>
            <div className="flex justify-end gap-3 pt-2">
              <Button type="button" variant="ghost" onClick={() => setDeletingMusic(null)}>
                Batal
              </Button>
              <Button
                variant="destructive"
                isLoading={isPending}
                onClick={() => handleDeleteMusic(deletingMusic)}
              >
                🔍 Preview Hapus
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* MODAL 4: Add Toggle */}
      <Modal isOpen={isAddToggleOpen} onClose={() => setIsAddToggleOpen(false)} title="Tambah Feature Toggle">
        <form onSubmit={handleCreateToggle} className="flex flex-col gap-4">
          <Input name="key" label="Key Toggle (misal: toggle_new_ui)" required placeholder="toggle_new_ui" />
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Status State</label>
            <select
              name="state"
              className="w-full h-11 px-4 rounded-xl border bg-white/80 dark:bg-slate-900/80 border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            >
              <option value="true">TRUE (Aktif)</option>
              <option value="false">FALSE (Non-Aktif)</option>
            </select>
          </div>
          <Input name="value" label="Key Value String" required placeholder="true / hash_key" />
          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="ghost" onClick={() => setIsAddToggleOpen(false)}>
              Batal
            </Button>
            <Button type="submit" isLoading={isPending}>
              🔍 Preview Diff
            </Button>
          </div>
        </form>
      </Modal>

      {/* MODAL 5: Edit Toggle */}
      <Modal isOpen={!!editingToggle} onClose={() => setEditingToggle(null)} title="Ubah Feature Toggle">
        {editingToggle && (
          <form onSubmit={handleUpdateToggle} className="flex flex-col gap-4">
            <Input name="key" label="Key Toggle" defaultValue={editingToggle.key} required />
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Status State</label>
              <select
                name="state"
                defaultValue={editingToggle.state ? "true" : "false"}
                className="w-full h-11 px-4 rounded-xl border bg-white/80 dark:bg-slate-900/80 border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              >
                <option value="true">TRUE (Aktif)</option>
                <option value="false">FALSE (Non-Aktif)</option>
              </select>
            </div>
            <Input name="value" label="Key Value String" defaultValue={editingToggle.value} required />
            <div className="flex justify-end gap-3 pt-2">
              <Button type="button" variant="ghost" onClick={() => setEditingToggle(null)}>
                Batal
              </Button>
              <Button type="submit" isLoading={isPending}>
                🔍 Preview Diff
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* MODAL 6: Confirm Delete Toggle */}
      <Modal isOpen={!!deletingToggle} onClose={() => setDeletingToggle(null)} title="Konfirmasi Hapus Toggle">
        {deletingToggle && (
          <div className="flex flex-col gap-4">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {dictCms.confirmDeleteDesc} Record: <code className="font-mono font-bold">{deletingToggle.key}</code>
            </p>
            <div className="flex justify-end gap-3 pt-2">
              <Button type="button" variant="ghost" onClick={() => setDeletingToggle(null)}>
                Batal
              </Button>
              <Button
                variant="destructive"
                isLoading={isPending}
                onClick={() => handleDeleteToggle(deletingToggle)}
              >
                🔍 Preview Hapus
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* MODAL 7: Add New Project Folder */}
      <Modal isOpen={isAddFolderOpen} onClose={() => setIsAddFolderOpen(false)} title="Tambah Folder Data Baru (MD5 Encrypted)">
        <form onSubmit={handleCreateFolder} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Pilih / Buat Folder Utama (Bundle Package)
            </label>
            <select
              value={selectedTopChoice}
              onChange={(e) => setSelectedTopChoice(e.target.value)}
              className="w-full h-11 px-4 rounded-xl border bg-white/80 dark:bg-slate-900/80 border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-xs font-semibold"
            >
              {Object.keys(groupedFolders).map((topHash) => {
                const topName = resolveMd5(topHash);
                return (
                  <option key={topHash} value={topName}>
                    📦 {topName} ({topHash.slice(0, 8)}...)
                  </option>
                );
              })}
              <option value="__NEW__">➕ + Buat Bundle / Project Utama Baru</option>
            </select>
          </div>

          {selectedTopChoice === "__NEW__" && (
            <Input
              label="Nama Bundle / Project Utama Baru (Plaintext)"
              required
              placeholder="misal: cyberpunk-s01-piano-bundle"
              value={customTopName}
              onChange={(e) => setCustomTopName(e.target.value)}
            />
          )}

          <Input
            label="Nama Game / App Baru (Plaintext)"
            required
            placeholder="misal: piano-tiles-cyber-2077"
            value={gameInputName}
            onChange={(e) => setGameInputName(e.target.value)}
            name="gameName"
          />

          <div className="p-3.5 rounded-xl bg-indigo-950/40 border border-indigo-500/30 flex flex-col gap-1.5 text-xs font-mono text-slate-300">
            <div className="flex items-center gap-1.5 font-bold text-indigo-400">
              <span>🔒 Skema Struktur Folder Enkripsi MD5:</span>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Folder akan dibuat di{" "}
              <code className="text-emerald-400 font-bold">
                src/data/lo/&lt;top_md5&gt;/8a5da52ed126447d359e70c05721a8aa/6654c734ccab8f440ff0825eb443dc7f/d2a57dc1d883fd21fb9951699df71cc7/&lt;game_md5&gt;/
              </code>{" "}
              dan mapping plaintext disimpan di <code className="text-indigo-300">src/data/md5-map.json</code>.
            </p>
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="ghost" onClick={() => setIsAddFolderOpen(false)}>
              Batal
            </Button>
            <Button type="submit" isLoading={isPending}>
              Buat Folder & Simpan
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
