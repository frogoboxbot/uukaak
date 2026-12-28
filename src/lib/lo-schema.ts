export type LoDataFileName = "music.json" | "toggle.json" | "monetize-apps.json";

export interface RawMusicItem {
  base_url: string;
  music_title: string;
  music_url: string;
}

export interface RawToggleItem {
  key: string;
  state: boolean;
  value: string;
}

export interface MonetizeConfig {
  testAdmobAppId: string;
  testAdmobBanner: string;
  testAdmobInterstitial: string;
  testAdmobRewarded: string;
  admobAppId: string;
  admobBannerID: string[];
  admobInterstitialID: string[];
  admobRewardedID: string[];
  admobRewardedInterstitialID: string[];
  admobAppOpenID: string[];
  unityGameID: string;
  unityInterstitialID: string[];
  unityBannerId: string[];
  unityRewardedID: string[];
  yandex_interstitial_id: string;
}

export interface ValidationResult<T> {
  valid: boolean;
  data?: T;
  errors: string[];
  warnings: string[];
}

export const MONETIZE_STRING_KEYS = [
  "testAdmobAppId",
  "testAdmobBanner",
  "testAdmobInterstitial",
  "testAdmobRewarded",
  "admobAppId",
  "unityGameID",
  "yandex_interstitial_id",
] as const;

export const MONETIZE_ARRAY_KEYS = [
  "admobBannerID",
  "admobInterstitialID",
  "admobRewardedID",
  "admobRewardedInterstitialID",
  "admobAppOpenID",
  "unityInterstitialID",
  "unityBannerId",
  "unityRewardedID",
] as const;

const MUSIC_ALLOWED_KEYS = new Set(["base_url", "music_title", "music_url"]);
const TOGGLE_ALLOWED_KEYS = new Set(["key", "state", "value"]);
const MONETIZE_KEY_ORDER = [
  "testAdmobAppId",
  "testAdmobBanner",
  "testAdmobInterstitial",
  "testAdmobRewarded",
  "admobAppId",
  "admobBannerID",
  "admobInterstitialID",
  "admobRewardedID",
  "admobRewardedInterstitialID",
  "admobAppOpenID",
  "unityGameID",
  "unityInterstitialID",
  "unityBannerId",
  "unityRewardedID",
  "yandex_interstitial_id",
] as const;
const MONETIZE_ALLOWED_KEYS = new Set<string>(MONETIZE_KEY_ORDER);

const MD5_SEGMENT_RE = /^[a-f0-9]{32}$/i;
const ADMOB_APP_ID_RE = /^ca-app-pub-\d{16}~\d{10}$/;
const ADMOB_UNIT_ID_RE = /^ca-app-pub-\d{16}\/\d{10}$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Validates and normalizes a relative folder path inside src/data/lo.
 * Strictly blocks traversal attacks and enforces 5-segment MD5 directory structure.
 */
export function normalizeRelativeFolderPath(input: string): string | null {
  const normalized = input.replace(/\\/g, "/").trim().replace(/^\/+|\/+$/g, "");
  if (!normalized || normalized.includes("..")) {
    return null;
  }

  const parts = normalized.split("/");
  if (parts.length !== 5) {
    return null;
  }

  if (!parts.every((part) => MD5_SEGMENT_RE.test(part))) {
    return null;
  }

  return parts.map((p) => p.toLowerCase()).join("/");
}

/**
 * Validates that a filename is one of the managed remote config JSON files.
 */
export function isAllowedLoFileName(fileName: string): fileName is LoDataFileName {
  return fileName === "music.json" || fileName === "toggle.json" || fileName === "monetize-apps.json";
}

/**
 * Validates `music.json` structure strictly so Android server contract never drifts.
 */
export function validateMusicList(input: unknown): ValidationResult<RawMusicItem[]> {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!Array.isArray(input)) {
    return { valid: false, errors: ["music.json harus berupa JSON array."], warnings };
  }

  const seenUrls = new Set<string>();
  const normalized: RawMusicItem[] = [];

  input.forEach((item, index) => {
    const prefix = `Item[${index}]`;
    if (!isPlainObject(item)) {
      errors.push(`${prefix} harus berupa object.`);
      return;
    }

    for (const key of Object.keys(item)) {
      if (!MUSIC_ALLOWED_KEYS.has(key)) {
        errors.push(`${prefix} memiliki key tidak dikenal: "${key}".`);
      }
    }

    const baseUrl = item.base_url;
    const musicTitle = item.music_title;
    const musicUrl = item.music_url;

    if (typeof baseUrl !== "string" || baseUrl.trim().length === 0) {
      errors.push(`${prefix}.base_url wajib berupa string tidak kosong.`);
    }
    if (typeof musicTitle !== "string") {
      errors.push(`${prefix}.music_title wajib berupa string.`);
    } else if (musicTitle.trim().length === 0) {
      warnings.push(`${prefix}.music_title kosong (legacy data).`);
    }
    if (typeof musicUrl !== "string" || musicUrl.trim().length === 0) {
      errors.push(`${prefix}.music_url wajib berupa string tidak kosong.`);
    }

    if (
      typeof baseUrl === "string" &&
      typeof musicTitle === "string" &&
      typeof musicUrl === "string"
    ) {
      const cleanUrl = musicUrl.trim();
      if (!cleanUrl.toLowerCase().endsWith(".mp3") && !cleanUrl.toLowerCase().endsWith(".mid")) {
        warnings.push(`${prefix}.music_url ("${cleanUrl}") tidak berakhiran .mp3/.mid.`);
      }
      if (seenUrls.has(`${baseUrl.trim()}|${cleanUrl}`)) {
        warnings.push(`${prefix} duplikat base_url + music_url ("${cleanUrl}").`);
      }
      seenUrls.add(`${baseUrl.trim()}|${cleanUrl}`);

      normalized.push({
        base_url: baseUrl.trim(),
        music_title: musicTitle.trim(),
        music_url: cleanUrl,
      });
    }
  });

  return {
    valid: errors.length === 0,
    data: errors.length === 0 ? normalized : undefined,
    errors,
    warnings,
  };
}

/**
 * Validates `toggle.json` structure strictly so feature flags keep exact types.
 */
export function validateToggleList(input: unknown): ValidationResult<RawToggleItem[]> {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!Array.isArray(input)) {
    return { valid: false, errors: ["toggle.json harus berupa JSON array."], warnings };
  }

  const seenKeys = new Set<string>();
  const normalized: RawToggleItem[] = [];

  input.forEach((item, index) => {
    const prefix = `Item[${index}]`;
    if (!isPlainObject(item)) {
      errors.push(`${prefix} harus berupa object.`);
      return;
    }

    for (const key of Object.keys(item)) {
      if (!TOGGLE_ALLOWED_KEYS.has(key)) {
        errors.push(`${prefix} memiliki key tidak dikenal: "${key}".`);
      }
    }

    const key = item.key;
    const state = item.state;
    const value = item.value;

    if (typeof key !== "string" || key.trim().length === 0) {
      errors.push(`${prefix}.key wajib berupa string tidak kosong.`);
    }
    if (typeof state !== "boolean") {
      errors.push(`${prefix}.state wajib berupa boolean (true/false), bukan ${typeof state}.`);
    }
    if (typeof value !== "string") {
      errors.push(`${prefix}.value wajib berupa string.`);
    }

    if (typeof key === "string" && typeof state === "boolean" && typeof value === "string") {
      const cleanKey = key.trim();
      if (seenKeys.has(cleanKey)) {
        warnings.push(`${prefix}.key ("${cleanKey}") terdeteksi duplikat.`);
      }
      seenKeys.add(cleanKey);

      normalized.push({
        key: cleanKey,
        state,
        value,
      });
    }
  });

  return {
    valid: errors.length === 0,
    data: errors.length === 0 ? normalized : undefined,
    errors,
    warnings,
  };
}

/**
 * Validates `monetize-apps.json` strictly preserving all 15 keys in canonical order.
 */
export function validateMonetizeConfig(input: unknown): ValidationResult<MonetizeConfig> {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!isPlainObject(input)) {
    return { valid: false, errors: ["monetize-apps.json harus berupa JSON object."], warnings };
  }

  for (const key of Object.keys(input)) {
    if (!MONETIZE_ALLOWED_KEYS.has(key)) {
      errors.push(`Key tidak dikenal di monetize-apps.json: "${key}".`);
    }
  }

  for (const requiredKey of MONETIZE_KEY_ORDER) {
    if (!(requiredKey in input)) {
      errors.push(`Key wajib hilang: "${requiredKey}".`);
    }
  }

  for (const key of MONETIZE_STRING_KEYS) {
    if (key in input && typeof input[key] !== "string") {
      errors.push(`Field "${key}" wajib berupa string.`);
    } else if (typeof input[key] === "string") {
      const val = (input[key] as string).trim();
      if ((key === "admobAppId" || key === "testAdmobAppId") && val && !ADMOB_APP_ID_RE.test(val)) {
        warnings.push(`Format "${key}" ("${val}") tidak sesuai pola ca-app-pub-xxxxxxxxxxxxxxxx~yyyyyyyyyy.`);
      }
      if (
        (key === "testAdmobBanner" || key === "testAdmobInterstitial" || key === "testAdmobRewarded") &&
        val &&
        !ADMOB_UNIT_ID_RE.test(val)
      ) {
        warnings.push(`Format "${key}" ("${val}") tidak sesuai pola ca-app-pub-xxxxxxxxxxxxxxxx/yyyyyyyyyy.`);
      }
    }
  }

  for (const key of MONETIZE_ARRAY_KEYS) {
    const val = input[key];
    if (key in input) {
      if (!Array.isArray(val)) {
        errors.push(`Field "${key}" wajib berupa array of string.`);
      } else {
        val.forEach((entry, idx) => {
          if (typeof entry !== "string") {
            errors.push(`Field "${key}[${idx}]" wajib berupa string.`);
          } else if (key.startsWith("admob") && entry.trim() && !ADMOB_UNIT_ID_RE.test(entry.trim())) {
            warnings.push(
              `Format "${key}[${idx}]" ("${entry.trim()}") tidak sesuai pola ca-app-pub-xxxxxxxxxxxxxxxx/yyyyyyyyyy.`
            );
          }
        });
      }
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors, warnings };
  }

  const normalized: MonetizeConfig = {
    testAdmobAppId: (input.testAdmobAppId as string).trim(),
    testAdmobBanner: (input.testAdmobBanner as string).trim(),
    testAdmobInterstitial: (input.testAdmobInterstitial as string).trim(),
    testAdmobRewarded: (input.testAdmobRewarded as string).trim(),
    admobAppId: (input.admobAppId as string).trim(),
    admobBannerID: (input.admobBannerID as string[]).map((s) => s.trim()),
    admobInterstitialID: (input.admobInterstitialID as string[]).map((s) => s.trim()),
    admobRewardedID: (input.admobRewardedID as string[]).map((s) => s.trim()),
    admobRewardedInterstitialID: (input.admobRewardedInterstitialID as string[]).map((s) => s.trim()),
    admobAppOpenID: (input.admobAppOpenID as string[]).map((s) => s.trim()),
    unityGameID: (input.unityGameID as string).trim(),
    unityInterstitialID: (input.unityInterstitialID as string[]).map((s) => s.trim()),
    unityBannerId: (input.unityBannerId as string[]).map((s) => s.trim()),
    unityRewardedID: (input.unityRewardedID as string[]).map((s) => s.trim()),
    yandex_interstitial_id: (input.yandex_interstitial_id as string).trim(),
  };

  return { valid: true, data: normalized, errors, warnings };
}

/**
 * Validates raw JSON string according to target filename schema.
 */
export function validateLoJsonString(
  fileName: LoDataFileName,
  jsonString: string
): ValidationResult<RawMusicItem[] | RawToggleItem[] | MonetizeConfig> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonString);
  } catch (err) {
    return {
      valid: false,
      errors: [`JSON syntax tidak valid: ${(err as Error).message}`],
      warnings: [],
    };
  }

  if (fileName === "music.json") return validateMusicList(parsed);
  if (fileName === "toggle.json") return validateToggleList(parsed);
  return validateMonetizeConfig(parsed);
}

/**
 * Serializes JSON cleanly matching existing repository formatting.
 */
export function formatLoJson(data: RawMusicItem[] | RawToggleItem[] | MonetizeConfig): string {
  return JSON.stringify(data, null, 2);
}
