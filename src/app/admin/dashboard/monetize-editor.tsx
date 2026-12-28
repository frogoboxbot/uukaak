"use client";

import React, { useMemo, useState } from "react";
import { Button, GlassCard, Input, Badge } from "@/app/_components/ui-components";
import {
  formatLoJson,
  validateLoJsonString,
  validateMonetizeConfig,
  type MonetizeConfig,
} from "@/lib/lo-schema";

type MonetizeArrayKey =
  | "admobBannerID"
  | "admobInterstitialID"
  | "admobRewardedID"
  | "admobRewardedInterstitialID"
  | "admobAppOpenID"
  | "unityInterstitialID"
  | "unityBannerId"
  | "unityRewardedID";

type MonetizeStringKey =
  | "testAdmobAppId"
  | "testAdmobBanner"
  | "testAdmobInterstitial"
  | "testAdmobRewarded"
  | "admobAppId"
  | "unityGameID"
  | "yandex_interstitial_id";

function cloneConfig(config: MonetizeConfig): MonetizeConfig {
  return {
    testAdmobAppId: config.testAdmobAppId ?? "",
    testAdmobBanner: config.testAdmobBanner ?? "",
    testAdmobInterstitial: config.testAdmobInterstitial ?? "",
    testAdmobRewarded: config.testAdmobRewarded ?? "",
    admobAppId: config.admobAppId ?? "",
    admobBannerID: [...(config.admobBannerID ?? [])],
    admobInterstitialID: [...(config.admobInterstitialID ?? [])],
    admobRewardedID: [...(config.admobRewardedID ?? [])],
    admobRewardedInterstitialID: [...(config.admobRewardedInterstitialID ?? [])],
    admobAppOpenID: [...(config.admobAppOpenID ?? [])],
    unityGameID: config.unityGameID ?? "",
    unityInterstitialID: [...(config.unityInterstitialID ?? [])],
    unityBannerId: [...(config.unityBannerId ?? [])],
    unityRewardedID: [...(config.unityRewardedID ?? [])],
    yandex_interstitial_id: config.yandex_interstitial_id ?? "",
  };
}

function StringListEditor({
  label,
  values,
  placeholder,
  onChange,
}: {
  label: string;
  values: string[];
  placeholder: string;
  onChange: (next: string[]) => void;
}) {
  const handleItemChange = (index: number, nextValue: string) => {
    const updated = [...values];
    updated[index] = nextValue;
    onChange(updated);
  };

  const handleAdd = () => {
    onChange([...values, ""]);
  };

  const handleRemove = (index: number) => {
    const updated = values.filter((_, i) => i !== index);
    onChange(updated.length > 0 ? updated : [""]);
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold tracking-wide text-slate-700 dark:text-slate-300">
          {label} <span className="text-slate-400 font-normal">({values.length})</span>
        </span>
        <button
          type="button"
          onClick={handleAdd}
          className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
        >
          + Tambah Item
        </button>
      </div>
      <div className="flex flex-col gap-2">
        {values.map((val, idx) => (
          <div key={idx} className="flex items-center gap-2">
            <Input
              value={val}
              placeholder={placeholder}
              onChange={(e) => handleItemChange(idx, e.target.value)}
              className="font-mono text-xs h-10"
            />
            <button
              type="button"
              onClick={() => handleRemove(idx)}
              className="h-10 px-3 rounded-xl bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-500/20 text-xs font-bold shrink-0 cursor-pointer"
              title="Hapus entry"
            >
              ✕
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

export function MonetizeEditor({
  initialConfig,
  folderLabel,
  title,
  isPending,
  onRequestPreview,
}: {
  initialConfig: MonetizeConfig | null;
  folderLabel: string;
  title: string;
  isPending: boolean;
  onRequestPreview: (proposedJson: string, commitMessage: string) => void;
}) {
  const [viewMode, setViewMode] = useState<"form" | "raw">("form");
  const [draft, setDraft] = useState<MonetizeConfig | null>(() =>
    initialConfig ? cloneConfig(initialConfig) : null
  );
  const [rawText, setRawText] = useState<string>(() =>
    initialConfig ? formatLoJson(cloneConfig(initialConfig)) : ""
  );
  const [lastSourceSignature, setLastSourceSignature] = useState<string>(() =>
    initialConfig ? JSON.stringify(initialConfig) : ""
  );

  const sourceSignature = initialConfig ? JSON.stringify(initialConfig) : "";
  if (sourceSignature !== lastSourceSignature) {
    setLastSourceSignature(sourceSignature);
    setDraft(initialConfig ? cloneConfig(initialConfig) : null);
    setRawText(initialConfig ? formatLoJson(cloneConfig(initialConfig)) : "");
  }

  const liveValidation = useMemo(() => {
    if (!draft) return null;
    if (viewMode === "raw") {
      return validateLoJsonString("monetize-apps.json", rawText);
    }
    return validateMonetizeConfig(draft);
  }, [draft, rawText, viewMode]);

  if (!initialConfig || !draft) {
    return (
      <GlassCard className="flex flex-col gap-4">
        <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">{title}</h3>
        <p className="text-sm text-slate-500">Config monetize-apps.json tidak ada di folder ini.</p>
      </GlassCard>
    );
  }

  const updateString = (key: MonetizeStringKey, value: string) => {
    setDraft((prev) => (prev ? { ...prev, [key]: value } : prev));
  };

  const updateArray = (key: MonetizeArrayKey, next: string[]) => {
    setDraft((prev) => (prev ? { ...prev, [key]: next } : prev));
  };

  const switchMode = (nextMode: "form" | "raw") => {
    if (nextMode === viewMode) return;
    if (nextMode === "raw") {
      setRawText(formatLoJson(draft));
      setViewMode("raw");
      return;
    }

    const parsed = validateLoJsonString("monetize-apps.json", rawText);
    if (parsed.valid && parsed.data && !Array.isArray(parsed.data)) {
      setDraft(cloneConfig(parsed.data));
      setViewMode("form");
    }
  };

  const handleReset = () => {
    const reset = cloneConfig(initialConfig);
    setDraft(reset);
    setRawText(formatLoJson(reset));
  };

  const handlePreview = () => {
    const proposed = viewMode === "raw" ? rawText : formatLoJson(draft);
    onRequestPreview(proposed, `cms(monetize-apps.json): UPDATE config`);
  };

  const canSwitchToForm =
    viewMode === "form" ||
    (() => {
      const check = validateLoJsonString("monetize-apps.json", rawText);
      return check.valid && check.data !== undefined && !Array.isArray(check.data);
    })();

  return (
    <GlassCard className="flex flex-col gap-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
        <div className="flex flex-col gap-1">
          <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">{title}</h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Edit seluruh 15 key AdMob, Unity & Yandex Ads — perubahan divalidasi & tampilkan diff sebelum commit.
          </span>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Badge variant="purple">Proyek: {folderLabel}</Badge>
          <div className="flex rounded-xl border border-slate-300 dark:border-slate-700 overflow-hidden text-xs font-semibold">
            <button
              type="button"
              disabled={!canSwitchToForm}
              onClick={() => switchMode("form")}
              className={`px-3 py-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                viewMode === "form"
                  ? "bg-indigo-600 text-white"
                  : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300"
              }`}
            >
              Form
            </button>
            <button
              type="button"
              onClick={() => switchMode("raw")}
              className={`px-3 py-1.5 cursor-pointer ${
                viewMode === "raw"
                  ? "bg-indigo-600 text-white"
                  : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300"
              }`}
            >
              Raw JSON
            </button>
          </div>
        </div>
      </div>

      {/* Live Validation Feedback */}
      {liveValidation && (!liveValidation.valid || liveValidation.warnings.length > 0) && (
        <div className="flex flex-col gap-2">
          {!liveValidation.valid && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-700 dark:text-red-300 text-xs">
              <div className="font-bold mb-1">❌ Validasi gagal:</div>
              <ul className="list-disc list-inside space-y-0.5 font-mono">
                {liveValidation.errors.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            </div>
          )}
          {liveValidation.warnings.length > 0 && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-300 text-xs">
              <div className="font-bold mb-1">⚠️ Catatan format:</div>
              <ul className="list-disc list-inside space-y-0.5">
                {liveValidation.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {viewMode === "raw" ? (
        <textarea
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          spellCheck={false}
          className="w-full min-h-[420px] p-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-950 text-emerald-200 font-mono text-xs leading-5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Google AdMob Production */}
          <div className="flex flex-col gap-4 p-4 rounded-xl bg-slate-100/80 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800">
            <h4 className="font-bold text-sm text-indigo-600 dark:text-indigo-400">
              Google AdMob (Production)
            </h4>
            <Input
              label="admobAppId"
              value={draft.admobAppId}
              placeholder="ca-app-pub-xxxxxxxxxxxxxxxx~yyyyyyyyyy"
              onChange={(e) => updateString("admobAppId", e.target.value)}
              className="font-mono text-xs h-10"
            />
            <StringListEditor
              label="admobBannerID"
              values={draft.admobBannerID}
              placeholder="ca-app-pub-xxxxxxxxxxxxxxxx/yyyyyyyyyy"
              onChange={(next) => updateArray("admobBannerID", next)}
            />
            <StringListEditor
              label="admobInterstitialID"
              values={draft.admobInterstitialID}
              placeholder="ca-app-pub-xxxxxxxxxxxxxxxx/yyyyyyyyyy"
              onChange={(next) => updateArray("admobInterstitialID", next)}
            />
            <StringListEditor
              label="admobRewardedID"
              values={draft.admobRewardedID}
              placeholder="ca-app-pub-xxxxxxxxxxxxxxxx/yyyyyyyyyy"
              onChange={(next) => updateArray("admobRewardedID", next)}
            />
            <StringListEditor
              label="admobRewardedInterstitialID"
              values={draft.admobRewardedInterstitialID}
              placeholder="ca-app-pub-xxxxxxxxxxxxxxxx/yyyyyyyyyy"
              onChange={(next) => updateArray("admobRewardedInterstitialID", next)}
            />
            <StringListEditor
              label="admobAppOpenID"
              values={draft.admobAppOpenID}
              placeholder="ca-app-pub-xxxxxxxxxxxxxxxx/yyyyyyyyyy"
              onChange={(next) => updateArray("admobAppOpenID", next)}
            />
          </div>

          <div className="flex flex-col gap-6">
            {/* Unity Ads */}
            <div className="flex flex-col gap-4 p-4 rounded-xl bg-slate-100/80 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800">
              <h4 className="font-bold text-sm text-indigo-600 dark:text-indigo-400">Unity Ads</h4>
              <Input
                label="unityGameID"
                value={draft.unityGameID}
                placeholder="1234567"
                onChange={(e) => updateString("unityGameID", e.target.value)}
                className="font-mono text-xs h-10"
              />
              <StringListEditor
                label="unityBannerId"
                values={draft.unityBannerId}
                placeholder="Banner_Android"
                onChange={(next) => updateArray("unityBannerId", next)}
              />
              <StringListEditor
                label="unityInterstitialID"
                values={draft.unityInterstitialID}
                placeholder="Interstitial_Android"
                onChange={(next) => updateArray("unityInterstitialID", next)}
              />
              <StringListEditor
                label="unityRewardedID"
                values={draft.unityRewardedID}
                placeholder="Rewarded_Android"
                onChange={(next) => updateArray("unityRewardedID", next)}
              />
            </div>

            {/* Yandex Ads */}
            <div className="flex flex-col gap-4 p-4 rounded-xl bg-slate-100/80 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800">
              <h4 className="font-bold text-sm text-indigo-600 dark:text-indigo-400">Yandex Ads</h4>
              <Input
                label="yandex_interstitial_id"
                value={draft.yandex_interstitial_id}
                placeholder="R-M-XXXXXXX-X"
                onChange={(e) => updateString("yandex_interstitial_id", e.target.value)}
                className="font-mono text-xs h-10"
              />
            </div>

            {/* Google AdMob Test IDs */}
            <div className="flex flex-col gap-4 p-4 rounded-xl bg-slate-100/80 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800">
              <h4 className="font-bold text-sm text-slate-700 dark:text-slate-300">
                Google AdMob (Test IDs)
              </h4>
              <Input
                label="testAdmobAppId"
                value={draft.testAdmobAppId}
                placeholder="ca-app-pub-3940256099942544~3347511713"
                onChange={(e) => updateString("testAdmobAppId", e.target.value)}
                className="font-mono text-xs h-10"
              />
              <Input
                label="testAdmobBanner"
                value={draft.testAdmobBanner}
                placeholder="ca-app-pub-3940256099942544/6300978111"
                onChange={(e) => updateString("testAdmobBanner", e.target.value)}
                className="font-mono text-xs h-10"
              />
              <Input
                label="testAdmobInterstitial"
                value={draft.testAdmobInterstitial}
                placeholder="ca-app-pub-3940256099942544/1033173712"
                onChange={(e) => updateString("testAdmobInterstitial", e.target.value)}
                className="font-mono text-xs h-10"
              />
              <Input
                label="testAdmobRewarded"
                value={draft.testAdmobRewarded}
                placeholder="ca-app-pub-3940256099942544/5224354917"
                onChange={(e) => updateString("testAdmobRewarded", e.target.value)}
                className="font-mono text-xs h-10"
              />
            </div>
          </div>
        </div>
      )}

      {/* Action Bar */}
      <div className="flex flex-wrap justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-800">
        <Button type="button" variant="ghost" onClick={handleReset} disabled={isPending}>
          Reset
        </Button>
        <Button type="button" variant="primary" isLoading={isPending} onClick={handlePreview}>
          🔍 Preview Diff & Commit
        </Button>
      </div>
    </GlassCard>
  );
}
