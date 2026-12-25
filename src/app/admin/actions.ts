"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  verifyAdminPassword,
  createAdminSession,
  deleteAdminSession,
  isAdminAuthenticated,
  isAdminPasswordConfigured,
} from "@/lib/admin-auth";
import {
  commitLoFileContent,
  createNewProjectFolder,
  readLoFileSnapshot,
} from "@/lib/lo-cms";
import {
  formatLoJson,
  isAllowedLoFileName,
  normalizeRelativeFolderPath,
  validateLoJsonString,
  type LoDataFileName,
} from "@/lib/lo-schema";
import { computeLineDiff, type JsonDiffResult } from "@/lib/json-diff";
import { getStorageConfig } from "@/lib/github-sync";

export interface PreviewChangeInput {
  relativeFolder: string;
  fileName: LoDataFileName;
  proposedJson: string;
  commitMessage: string;
}

export interface PreviewChangeResult {
  success: boolean;
  valid: boolean;
  errors: string[];
  warnings: string[];
  repoPath: string;
  relativeFolder: string;
  fileName: LoDataFileName;
  beforeJson: string;
  afterJson: string;
  diff: JsonDiffResult | null;
  baseSha?: string;
  storageMode: "github" | "local";
  commitMessage: string;
  message?: string;
}

export interface CommitChangeResult {
  success: boolean;
  message: string;
  mode: "github" | "local";
  pushed: boolean;
  commitHash: string;
  commitUrl?: string;
}

export async function loginAdminAction(
  prevState: { error?: string } | null,
  formData: FormData
): Promise<{ error?: string }> {
  void prevState;
  if (!isAdminPasswordConfigured()) {
    return { error: "ADMIN_PASSWORD belum diatur di environment server." };
  }

  const password = (formData.get("password") as string) || "";
  if (!password) {
    return { error: "Kata sandi tidak boleh kosong." };
  }

  const isValid = await verifyAdminPassword(password);
  if (!isValid) {
    return { error: "Kata sandi admin tidak sah!" };
  }

  await createAdminSession();
  redirect("/admin/dashboard");
}

export async function logoutAdminAction(): Promise<never> {
  await deleteAdminSession();
  redirect("/admin/login");
}

/**
 * Validates proposed JSON changes strictly and builds a unified diff against current source-of-truth.
 */
export async function previewJsonChangeAction(input: PreviewChangeInput): Promise<PreviewChangeResult> {
  const isAuth = await isAdminAuthenticated();
  const storageMode = getStorageConfig().mode;

  if (!isAuth) {
    return {
      success: false,
      valid: false,
      errors: ["Unauthorized: sesi admin tidak aktif."],
      warnings: [],
      repoPath: "",
      relativeFolder: input.relativeFolder,
      fileName: input.fileName,
      beforeJson: "",
      afterJson: "",
      diff: null,
      storageMode,
      commitMessage: input.commitMessage,
    };
  }

  const safeFolder = normalizeRelativeFolderPath(input.relativeFolder);
  if (!safeFolder || !isAllowedLoFileName(input.fileName)) {
    return {
      success: false,
      valid: false,
      errors: ["Target folder atau nama file tidak valid."],
      warnings: [],
      repoPath: "",
      relativeFolder: input.relativeFolder,
      fileName: input.fileName,
      beforeJson: "",
      afterJson: "",
      diff: null,
      storageMode,
      commitMessage: input.commitMessage,
    };
  }

  let snapshot;
  try {
    snapshot = await readLoFileSnapshot(safeFolder, input.fileName);
  } catch (err) {
    return {
      success: false,
      valid: false,
      errors: [`Gagal membaca file sumber: ${(err as Error).message}`],
      warnings: [],
      repoPath: `src/data/lo/${safeFolder}/${input.fileName}`,
      relativeFolder: safeFolder,
      fileName: input.fileName,
      beforeJson: "",
      afterJson: "",
      diff: null,
      storageMode,
      commitMessage: input.commitMessage,
    };
  }

  const beforeJson = snapshot?.exists ? snapshot.content.replace(/\r\n/g, "\n").trimEnd() : "";
  const repoPath = snapshot?.repoPath || `src/data/lo/${safeFolder}/${input.fileName}`;
  const validation = validateLoJsonString(input.fileName, input.proposedJson);

  if (!validation.valid || !validation.data) {
    return {
      success: true,
      valid: false,
      errors: validation.errors,
      warnings: validation.warnings,
      repoPath,
      relativeFolder: safeFolder,
      fileName: input.fileName,
      beforeJson,
      afterJson: input.proposedJson,
      diff: null,
      baseSha: snapshot?.sha,
      storageMode,
      commitMessage: input.commitMessage,
    };
  }

  const afterJson = formatLoJson(validation.data);
  const diff = computeLineDiff(beforeJson, afterJson);

  return {
    success: true,
    valid: true,
    errors: [],
    warnings: validation.warnings,
    repoPath,
    relativeFolder: safeFolder,
    fileName: input.fileName,
    beforeJson,
    afterJson,
    diff,
    baseSha: snapshot?.sha,
    storageMode,
    commitMessage: input.commitMessage.trim() || `cms(${input.fileName}): UPDATE`,
  };
}

/**
 * Re-validates JSON on the server and commits it via GitHub Contents API (or local disk).
 */
export async function commitJsonChangeAction(input: {
  relativeFolder: string;
  fileName: LoDataFileName;
  jsonString: string;
  commitMessage: string;
  expectedSha?: string;
}): Promise<CommitChangeResult> {
  const isAuth = await isAdminAuthenticated();
  const storageMode = getStorageConfig().mode;
  if (!isAuth) {
    return {
      success: false,
      message: "Unauthorized: sesi admin tidak aktif.",
      mode: storageMode,
      pushed: false,
      commitHash: "",
    };
  }

  const safeFolder = normalizeRelativeFolderPath(input.relativeFolder);
  if (!safeFolder || !isAllowedLoFileName(input.fileName)) {
    return {
      success: false,
      message: "Target folder atau nama file tidak valid.",
      mode: storageMode,
      pushed: false,
      commitHash: "",
    };
  }

  const message = input.commitMessage.trim() || `cms(${input.fileName}): UPDATE`;
  const result = await commitLoFileContent({
    relativeFolder: safeFolder,
    fileName: input.fileName,
    jsonString: input.jsonString,
    commitMessage: message,
    expectedSha: input.expectedSha,
  });

  if (!result.success) {
    return {
      success: false,
      message: result.error || "Gagal menyimpan perubahan.",
      mode: result.mode,
      pushed: false,
      commitHash: "",
    };
  }

  revalidatePath("/admin/dashboard");
  revalidatePath("/admin/preview");

  const statusText = result.pushed
    ? `Berhasil commit & push ${input.fileName} ke GitHub (${result.commitHash})!`
    : `Berhasil menyimpan ${input.fileName} ke disk lokal (GITHUB_TOKEN belum aktif — belum di-push).`;

  return {
    success: true,
    message: statusText,
    mode: result.mode,
    pushed: result.pushed,
    commitHash: result.commitHash,
    commitUrl: result.commitUrl,
  };
}

export async function createFolderAction(
  formData: FormData
): Promise<{ success: boolean; message: string; relativePath?: string }> {
  const isAuth = await isAdminAuthenticated();
  if (!isAuth) {
    return { success: false, message: "Unauthorized" };
  }

  const topFolderName = (formData.get("topFolderName") as string) || "";
  const gameName = (formData.get("gameName") as string) || "";

  if (!topFolderName || !gameName) {
    return { success: false, message: "Nama folder utama dan nama game wajib diisi." };
  }

  const res = await createNewProjectFolder({ topFolderName, gameName });
  if (res.success) {
    revalidatePath("/admin/dashboard");
    revalidatePath("/admin/preview");
    return {
      success: true,
      message: res.message,
      relativePath: res.relativePath,
    };
  }

  return { success: false, message: res.message };
}
