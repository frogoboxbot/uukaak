import "server-only";
import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import { encrypt } from "@/lib/crypto";
import { obfuscateId } from "@/lib/obfuscator";
import {
  getFolderDisplayName,
  hydrateMd5Map,
  parseFolderPath,
  registerMd5MappingInMemory,
  KNOWN_MD5_MAP,
} from "@/lib/md5-map";
import {
  getRepoFileContent,
  getStorageConfig,
  listRepoFilesUnder,
  putRepoFileContent,
  type CommitStatus,
} from "@/lib/github-sync";
import {
  formatLoJson,
  isAllowedLoFileName,
  normalizeRelativeFolderPath,
  validateLoJsonString,
  validateMonetizeConfig,
  validateMusicList,
  validateToggleList,
  type LoDataFileName,
  type MonetizeConfig,
  type RawMusicItem,
  type RawToggleItem,
} from "@/lib/lo-schema";

export type { MonetizeConfig, RawMusicItem, RawToggleItem, LoDataFileName };

export interface MusicItem {
  id: number;
  obfuscatedId: string;
  base_url: string;
  music_title: string;
  music_url: string;
  encryptedTitle?: string;
}

export interface ToggleItem {
  id: number;
  obfuscatedId: string;
  key: string;
  state: boolean;
  value: string;
  encryptedValue?: string;
}

export interface ProjectFolder {
  id: string;
  relativePath: string;
  fullPath: string;
  name: string;
  topFolderHash: string;
  gameFolderHash: string;
  gameName: string;
}

export interface LoFileSnapshot {
  repoPath: string;
  relativeFolder: string;
  fileName: LoDataFileName;
  content: string;
  sha?: string;
  exists: boolean;
}

const DATA_REPO_PREFIX = "src/data/lo";
const DATA_DIR = path.join(process.cwd(), "src", "data", "lo");
const MD5_MAP_REPO_PATH = "src/data/md5-map.json";
const MD5_MAP_FILE = path.join(process.cwd(), "src", "data", "md5-map.json");

const API_HASH = "8a5da52ed126447d359e70c05721a8aa"; // md5("api")
const V1_HASH = "6654c734ccab8f440ff0825eb443dc7f"; // md5("v1")
const APP_HASH = "d2a57dc1d883fd21fb9951699df71cc7"; // md5("app")

function toRepoPath(relativeFolder: string, fileName: LoDataFileName): string {
  return `${DATA_REPO_PREFIX}/${relativeFolder}/${fileName}`;
}

function toLocalFilePath(relativeFolder: string, fileName: LoDataFileName): string {
  const safePath = normalizeRelativeFolderPath(relativeFolder);
  if (!safePath) {
    throw new Error("Path folder tidak valid.");
  }
  const resolved = path.resolve(DATA_DIR, safePath, fileName);
  const rootResolved = path.resolve(DATA_DIR);
  if (!resolved.startsWith(rootResolved + path.sep)) {
    throw new Error("Akses path di luar src/data/lo ditolak.");
  }
  return resolved;
}

async function loadMd5MapFromStorage(): Promise<Record<string, string>> {
  const config = getStorageConfig();
  try {
    if (config.mode === "github") {
      const snapshot = await getRepoFileContent(MD5_MAP_REPO_PATH);
      if (snapshot) {
        const parsed = JSON.parse(snapshot.content) as Record<string, string>;
        hydrateMd5Map(parsed);
        return { ...KNOWN_MD5_MAP, ...parsed };
      }
    } else {
      const raw = await fs.readFile(MD5_MAP_FILE, "utf-8");
      const parsed = JSON.parse(raw) as Record<string, string>;
      hydrateMd5Map(parsed);
      return { ...KNOWN_MD5_MAP, ...parsed };
    }
  } catch (err) {
    console.warn("[lo-cms] Unable to refresh md5-map.json, using bundled map:", (err as Error).message);
  }
  return { ...KNOWN_MD5_MAP };
}

async function findLocalJsonFiles(dir: string, targetNames: Set<string>): Promise<string[]> {
  let results: string[] = [];
  try {
    const list = await fs.readdir(dir, { withFileTypes: true });
    for (const file of list) {
      const fullPath = path.join(dir, file.name);
      if (file.isDirectory()) {
        const nested = await findLocalJsonFiles(fullPath, targetNames);
        results = results.concat(nested);
      } else if (targetNames.has(file.name)) {
        results.push(fullPath);
      }
    }
  } catch (error) {
    console.error(`Error scanning directory ${dir}:`, error);
  }
  return results;
}

/**
 * Lists all managed MD5 project folders from GitHub Trees API (cloud) or local disk.
 */
export async function getAllProjectFolders(): Promise<ProjectFolder[]> {
  const config = getStorageConfig();
  const md5Map = await loadMd5MapFromStorage();
  const folderMap = new Map<string, ProjectFolder>();

  const registerFolder = (relativePath: string): void => {
    const normalized = normalizeRelativeFolderPath(relativePath);
    if (!normalized || folderMap.has(normalized)) return;

    const parsed = parseFolderPath(normalized, md5Map);
    folderMap.set(normalized, {
      id: normalized,
      relativePath: normalized,
      fullPath: path.join(DATA_DIR, normalized),
      name: getFolderDisplayName(normalized, md5Map),
      topFolderHash: parsed.topFolderHash,
      gameFolderHash: parsed.gameFolderHash,
      gameName: parsed.gameName,
    });
  };

  if (config.mode === "github") {
    try {
      const repoPaths = await listRepoFilesUnder(DATA_REPO_PREFIX);
      for (const repoPath of repoPaths) {
        const fileName = repoPath.split("/").pop() || "";
        if (!isAllowedLoFileName(fileName)) continue;
        const rel = repoPath.slice(DATA_REPO_PREFIX.length + 1, -(fileName.length + 1));
        registerFolder(rel);
      }
    } catch (err) {
      console.error("[lo-cms] GitHub tree scan failed, falling back to local scan:", (err as Error).message);
    }
  }

  if (folderMap.size === 0) {
    const targetNames = new Set(["music.json", "toggle.json", "monetize-apps.json"]);
    const files = await findLocalJsonFiles(DATA_DIR, targetNames);
    for (const file of files) {
      const dir = path.dirname(file);
      const rel = path.relative(DATA_DIR, dir).replace(/\\/g, "/");
      registerFolder(rel);
    }
  }

  return Array.from(folderMap.values()).sort((a, b) => a.relativePath.localeCompare(b.relativePath));
}

async function resolveSelectedFolder(targetFolder?: string): Promise<string> {
  const folders = await getAllProjectFolders();
  if (folders.length === 0) {
    return "";
  }

  if (targetFolder) {
    const normalized = normalizeRelativeFolderPath(targetFolder);
    if (normalized) {
      const matched = folders.find((f) => f.relativePath === normalized);
      if (matched) return matched.relativePath;
    }
    const exactFull = folders.find((f) => f.fullPath === targetFolder);
    if (exactFull) return exactFull.relativePath;
  }

  return folders[0].relativePath;
}

/**
 * Reads a raw JSON file snapshot (content + optional GitHub blob SHA) from the active storage backend.
 */
export async function readLoFileSnapshot(
  targetFolder: string | undefined,
  fileName: LoDataFileName
): Promise<LoFileSnapshot | null> {
  const relativeFolder = await resolveSelectedFolder(targetFolder);
  if (!relativeFolder) return null;

  const repoPath = toRepoPath(relativeFolder, fileName);
  const config = getStorageConfig();

  if (config.mode === "github") {
    const remote = await getRepoFileContent(repoPath);
    if (!remote) {
      return { repoPath, relativeFolder, fileName, content: "", exists: false };
    }
    return {
      repoPath,
      relativeFolder,
      fileName,
      content: remote.content,
      sha: remote.sha,
      exists: true,
    };
  }

  const localPath = toLocalFilePath(relativeFolder, fileName);
  try {
    const content = await fs.readFile(localPath, "utf-8");
    return { repoPath, relativeFolder, fileName, content, exists: true };
  } catch {
    return { repoPath, relativeFolder, fileName, content: "", exists: false };
  }
}

export async function getMusicList(
  targetFolder?: string
): Promise<{ items: MusicItem[]; filePath: string; selectedFolder: string }> {
  const snapshot = await readLoFileSnapshot(targetFolder, "music.json");
  if (!snapshot) {
    return { items: [], filePath: "", selectedFolder: "" };
  }

  if (!snapshot.exists) {
    return { items: [], filePath: snapshot.repoPath, selectedFolder: snapshot.relativeFolder };
  }

  try {
    const rawData = JSON.parse(snapshot.content) as RawMusicItem[];
    if (!Array.isArray(rawData)) {
      return { items: [], filePath: snapshot.repoPath, selectedFolder: snapshot.relativeFolder };
    }

    const items: MusicItem[] = rawData.map((item, idx) => {
      const id = idx + 1;
      const obfuscatedId = obfuscateId(id);
      const title = item.music_title || "";
      const encryptedTitle = title ? encrypt(title) : "";
      return {
        id,
        obfuscatedId,
        base_url: item.base_url || "",
        music_title: title,
        music_url: item.music_url || "",
        encryptedTitle,
      };
    });

    return { items, filePath: snapshot.repoPath, selectedFolder: snapshot.relativeFolder };
  } catch {
    return { items: [], filePath: snapshot.repoPath, selectedFolder: snapshot.relativeFolder };
  }
}

export async function getToggleList(
  targetFolder?: string
): Promise<{ items: ToggleItem[]; filePath: string; selectedFolder: string }> {
  const snapshot = await readLoFileSnapshot(targetFolder, "toggle.json");
  if (!snapshot) {
    return { items: [], filePath: "", selectedFolder: "" };
  }

  if (!snapshot.exists) {
    return { items: [], filePath: snapshot.repoPath, selectedFolder: snapshot.relativeFolder };
  }

  try {
    const rawData = JSON.parse(snapshot.content) as RawToggleItem[];
    if (!Array.isArray(rawData)) {
      return { items: [], filePath: snapshot.repoPath, selectedFolder: snapshot.relativeFolder };
    }

    const items: ToggleItem[] = rawData.map((item, idx) => {
      const id = idx + 1;
      const obfuscatedId = obfuscateId(id);
      const val = item.value ?? "";
      const encryptedValue = val ? encrypt(val) : "";
      return {
        id,
        obfuscatedId,
        key: item.key || "",
        state: Boolean(item.state),
        value: val,
        encryptedValue,
      };
    });

    return { items, filePath: snapshot.repoPath, selectedFolder: snapshot.relativeFolder };
  } catch {
    return { items: [], filePath: snapshot.repoPath, selectedFolder: snapshot.relativeFolder };
  }
}

export async function getMonetizeConfig(
  targetFolder?: string
): Promise<{ config: MonetizeConfig | null; filePath: string; selectedFolder: string }> {
  const snapshot = await readLoFileSnapshot(targetFolder, "monetize-apps.json");
  if (!snapshot) {
    return { config: null, filePath: "", selectedFolder: "" };
  }

  if (!snapshot.exists) {
    return { config: null, filePath: snapshot.repoPath, selectedFolder: snapshot.relativeFolder };
  }

  try {
    const parsed = JSON.parse(snapshot.content) as unknown;
    const validated = validateMonetizeConfig(parsed);
    if (validated.valid && validated.data) {
      return { config: validated.data, filePath: snapshot.repoPath, selectedFolder: snapshot.relativeFolder };
    }
    return {
      config: parsed as MonetizeConfig,
      filePath: snapshot.repoPath,
      selectedFolder: snapshot.relativeFolder,
    };
  } catch {
    return { config: null, filePath: snapshot.repoPath, selectedFolder: snapshot.relativeFolder };
  }
}

/**
 * Validates and commits a remote config JSON file via GitHub Contents API or local disk.
 */
export async function commitLoFileContent(params: {
  relativeFolder: string;
  fileName: LoDataFileName;
  jsonString: string;
  commitMessage: string;
  expectedSha?: string;
}): Promise<CommitStatus> {
  const timestamp = new Date().toISOString();
  const safeFolder = normalizeRelativeFolderPath(params.relativeFolder);
  if (!safeFolder || !isAllowedLoFileName(params.fileName)) {
    return {
      success: false,
      mode: getStorageConfig().mode,
      pushed: false,
      commitHash: "",
      timestamp,
      message: params.commitMessage,
      author: "",
      error: "Target folder atau nama file tidak valid.",
    };
  }

  const validation = validateLoJsonString(params.fileName, params.jsonString);
  if (!validation.valid || !validation.data) {
    return {
      success: false,
      mode: getStorageConfig().mode,
      pushed: false,
      commitHash: "",
      timestamp,
      message: params.commitMessage,
      author: "",
      error: `Validasi skema gagal: ${validation.errors.join("; ")}`,
    };
  }

  const canonicalJson = formatLoJson(validation.data);
  const repoPath = toRepoPath(safeFolder, params.fileName);
  const storage = getStorageConfig();

  if (storage.mode === "github") {
    return putRepoFileContent({
      repoPath,
      content: canonicalJson,
      message: params.commitMessage,
      expectedSha: params.expectedSha,
    });
  }

  try {
    const localPath = toLocalFilePath(safeFolder, params.fileName);
    await fs.mkdir(path.dirname(localPath), { recursive: true });
    await fs.writeFile(localPath, canonicalJson, "utf-8");
    return {
      success: true,
      mode: "local",
      pushed: false,
      commitHash: "local-disk",
      timestamp,
      message: params.commitMessage,
      author: "local-fs",
    };
  } catch (err) {
    return {
      success: false,
      mode: "local",
      pushed: false,
      commitHash: "",
      timestamp,
      message: params.commitMessage,
      author: "",
      error: `Gagal menulis file lokal: ${(err as Error).message}`,
    };
  }
}

export async function saveMusicList(
  relativeFolder: string,
  items: RawMusicItem[],
  commitMessage = "cms(music.json): update records"
): Promise<CommitStatus> {
  const validated = validateMusicList(items);
  if (!validated.valid || !validated.data) {
    return {
      success: false,
      mode: getStorageConfig().mode,
      pushed: false,
      commitHash: "",
      timestamp: new Date().toISOString(),
      message: commitMessage,
      author: "",
      error: validated.errors.join("; "),
    };
  }
  return commitLoFileContent({
    relativeFolder,
    fileName: "music.json",
    jsonString: formatLoJson(validated.data),
    commitMessage,
  });
}

export async function saveToggleList(
  relativeFolder: string,
  items: RawToggleItem[],
  commitMessage = "cms(toggle.json): update records"
): Promise<CommitStatus> {
  const validated = validateToggleList(items);
  if (!validated.valid || !validated.data) {
    return {
      success: false,
      mode: getStorageConfig().mode,
      pushed: false,
      commitHash: "",
      timestamp: new Date().toISOString(),
      message: commitMessage,
      author: "",
      error: validated.errors.join("; "),
    };
  }
  return commitLoFileContent({
    relativeFolder,
    fileName: "toggle.json",
    jsonString: formatLoJson(validated.data),
    commitMessage,
  });
}

export async function saveMonetizeConfig(
  relativeFolder: string,
  config: MonetizeConfig,
  commitMessage = "cms(monetize-apps.json): update config"
): Promise<CommitStatus> {
  const validated = validateMonetizeConfig(config);
  if (!validated.valid || !validated.data) {
    return {
      success: false,
      mode: getStorageConfig().mode,
      pushed: false,
      commitHash: "",
      timestamp: new Date().toISOString(),
      message: commitMessage,
      author: "",
      error: validated.errors.join("; "),
    };
  }
  return commitLoFileContent({
    relativeFolder,
    fileName: "monetize-apps.json",
    jsonString: formatLoJson(validated.data),
    commitMessage,
  });
}

export function toMd5(text: string): string {
  return crypto.createHash("md5").update(text.trim()).digest("hex");
}

/**
 * Persists new MD5 -> plaintext entries into `src/data/md5-map.json` (never rewrites .ts source!).
 */
export async function registerMd5Mappings(entries: Array<{ hash: string; plaintext: string }>): Promise<void> {
  const validEntries = entries
    .map((e) => ({ hash: e.hash.trim().toLowerCase(), plaintext: e.plaintext.trim() }))
    .filter((e) => /^[a-f0-9]{32}$/.test(e.hash) && e.plaintext.length > 0);

  if (validEntries.length === 0) return;

  for (const entry of validEntries) {
    registerMd5MappingInMemory(entry.hash, entry.plaintext);
  }

  const config = getStorageConfig();

  if (config.mode === "github") {
    const existing = await getRepoFileContent(MD5_MAP_REPO_PATH);
    const currentMap: Record<string, string> = existing ? (JSON.parse(existing.content) as Record<string, string>) : {};
    let changed = false;

    for (const entry of validEntries) {
      if (currentMap[entry.hash] !== entry.plaintext) {
        currentMap[entry.hash] = entry.plaintext;
        changed = true;
      }
    }

    if (changed) {
      const result = await putRepoFileContent({
        repoPath: MD5_MAP_REPO_PATH,
        content: JSON.stringify(currentMap, null, 2) + "\n",
        message: `cms(md5-map.json): register ${validEntries.map((e) => e.plaintext).join(", ")}`,
        expectedSha: existing?.sha,
      });
      if (!result.success) {
        throw new Error(result.error || "Gagal menyimpan md5-map.json ke GitHub.");
      }
    }
    return;
  }

  let currentMap: Record<string, string> = { ...KNOWN_MD5_MAP };
  try {
    const raw = await fs.readFile(MD5_MAP_FILE, "utf-8");
    currentMap = JSON.parse(raw) as Record<string, string>;
  } catch {
    // Seed from memory map if file missing
  }

  let changed = false;
  for (const entry of validEntries) {
    if (currentMap[entry.hash] !== entry.plaintext) {
      currentMap[entry.hash] = entry.plaintext;
      changed = true;
    }
  }

  if (changed) {
    await fs.mkdir(path.dirname(MD5_MAP_FILE), { recursive: true });
    await fs.writeFile(MD5_MAP_FILE, JSON.stringify(currentMap, null, 2) + "\n", "utf-8");
  }
}

export async function createNewProjectFolder({
  topFolderName,
  gameName,
}: {
  topFolderName: string;
  gameName: string;
}): Promise<{ success: boolean; message: string; relativePath?: string; commitHash?: string }> {
  try {
    const cleanTop = topFolderName.trim();
    const cleanGame = gameName.trim();

    if (!cleanTop || !cleanGame) {
      return { success: false, message: "Nama folder utama dan nama game wajib diisi." };
    }

    const md5ToRegister: Array<{ hash: string; plaintext: string }> = [];

    const isTopAlreadyHash = /^[a-f0-9]{32}$/i.test(cleanTop);
    const topHash = isTopAlreadyHash ? cleanTop.toLowerCase() : toMd5(cleanTop);
    if (!isTopAlreadyHash) {
      md5ToRegister.push({ hash: topHash, plaintext: cleanTop });
    }

    const isGameAlreadyHash = /^[a-f0-9]{32}$/i.test(cleanGame);
    const gameHash = isGameAlreadyHash ? cleanGame.toLowerCase() : toMd5(cleanGame);
    if (!isGameAlreadyHash) {
      md5ToRegister.push({ hash: gameHash, plaintext: cleanGame });
    }

    const relativePath = `${topHash}/${API_HASH}/${V1_HASH}/${APP_HASH}/${gameHash}`;
    const defaultMonetize: MonetizeConfig = {
      testAdmobAppId: "ca-app-pub-3940256099942544~3347511713",
      testAdmobBanner: "ca-app-pub-3940256099942544/6300978111",
      testAdmobInterstitial: "ca-app-pub-3940256099942544/1033173712",
      testAdmobRewarded: "ca-app-pub-3940256099942544/5224354917",
      admobAppId: "",
      admobBannerID: [""],
      admobInterstitialID: [""],
      admobRewardedID: [""],
      admobRewardedInterstitialID: [""],
      admobAppOpenID: [""],
      unityGameID: "",
      unityInterstitialID: [""],
      unityBannerId: [""],
      unityRewardedID: [""],
      yandex_interstitial_id: "",
    };

    const storage = getStorageConfig();
    let lastCommitHash = "local-disk";

    const filesToCreate: Array<{ fileName: LoDataFileName; content: string }> = [
      { fileName: "music.json", content: "[]" },
      { fileName: "toggle.json", content: "[]" },
      { fileName: "monetize-apps.json", content: formatLoJson(defaultMonetize) },
    ];

    for (const file of filesToCreate) {
      let alreadyExists = false;
      if (storage.mode === "github") {
        const remote = await getRepoFileContent(toRepoPath(relativePath, file.fileName));
        alreadyExists = remote !== null;
      } else {
        try {
          await fs.access(toLocalFilePath(relativePath, file.fileName));
          alreadyExists = true;
        } catch {
          alreadyExists = false;
        }
      }
      if (alreadyExists) continue;

      const result = await commitLoFileContent({
        relativeFolder: relativePath,
        fileName: file.fileName,
        jsonString: file.content,
        commitMessage: `cms(${file.fileName}): CREATE folder ${cleanTop}/${cleanGame}`,
      });

      if (!result.success) {
        return {
          success: false,
          message: result.error || `Gagal membuat ${file.fileName}.`,
        };
      }
      lastCommitHash = result.commitHash;
    }

    await registerMd5Mappings(md5ToRegister);

    const storageLabel = storage.mode === "github" ? `GitHub (${lastCommitHash})` : "disk lokal";
    return {
      success: true,
      message: `Folder '${cleanGame}' (MD5: ${gameHash.slice(0, 8)}...) berhasil dibuat via ${storageLabel}!`,
      relativePath,
      commitHash: lastCommitHash,
    };
  } catch (err) {
    console.error("Failed to create new project folder:", err);
    return {
      success: false,
      message: `Gagal membuat folder baru: ${(err as Error).message}`,
    };
  }
}
