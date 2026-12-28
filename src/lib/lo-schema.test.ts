import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  formatLoJson,
  normalizeRelativeFolderPath,
  validateLoJsonString,
  validateMonetizeConfig,
  validateMusicList,
  validateToggleList,
} from "./lo-schema";
import { compactDiffLines, computeLineDiff } from "./json-diff";

describe("lo-schema", () => {
  it("normalizes valid 5-segment MD5 paths and rejects traversal", () => {
    const valid =
      "6435a81a05f577fbc6298f1e3ba1c108/8a5da52ed126447d359e70c05721a8aa/6654c734ccab8f440ff0825eb443dc7f/d2a57dc1d883fd21fb9951699df71cc7/09e50ec195dd3fd05138b32fe29b7eb8";
    expect(normalizeRelativeFolderPath(valid)).toBe(valid);
    expect(normalizeRelativeFolderPath(`/${valid}/`)).toBe(valid);
    expect(normalizeRelativeFolderPath("../etc/passwd")).toBeNull();
    expect(normalizeRelativeFolderPath("invalid/short/path")).toBeNull();
  });

  it("rejects music items with unknown keys or invalid fields and warns on legacy empty title", () => {
    expect(validateMusicList([{ base_url: "/a/", music_title: "t", music_url: "t.mp3" }]).valid).toBe(true);
    expect(validateMusicList([{ base_url: "/a/", music_title: "t", music_url: "t.mp3", extra: 1 }]).valid).toBe(false);
    expect(validateMusicList([{ base_url: "", music_title: "t", music_url: "t.mp3" }]).valid).toBe(false);
    const emptyTitle = validateMusicList([{ base_url: "/a/", music_title: "", music_url: ".mp3" }]);
    expect(emptyTitle.valid).toBe(true);
    expect(emptyTitle.warnings.length).toBeGreaterThan(0);
    expect(validateMusicList({}).valid).toBe(false);
  });

  it("enforces strict boolean state on toggle.json", () => {
    expect(validateToggleList([{ key: "k", state: true, value: "true" }]).valid).toBe(true);
    expect(validateToggleList([{ key: "k", state: "true", value: "true" }]).valid).toBe(false);
  });

  it("requires all 15 keys on monetize-apps.json and preserves order", () => {
    const sample = {
      testAdmobAppId: "",
      testAdmobBanner: "",
      testAdmobInterstitial: "",
      testAdmobRewarded: "",
      admobAppId: "ca-app-pub-1234567890123456~1234567890",
      admobBannerID: [""],
      admobInterstitialID: ["ca-app-pub-1234567890123456/1234567890"],
      admobRewardedID: [""],
      admobRewardedInterstitialID: [""],
      admobAppOpenID: [""],
      unityGameID: "",
      unityInterstitialID: ["Interstitial_Android"],
      unityBannerId: [""],
      unityRewardedID: [""],
      yandex_interstitial_id: "",
    };

    const res = validateMonetizeConfig(sample);
    expect(res.valid).toBe(true);
    expect(Object.keys(res.data!)).toEqual(Object.keys(sample));

    const missing = { ...sample } as Record<string, unknown>;
    delete missing.admobAppOpenID;
    expect(validateMonetizeConfig(missing).valid).toBe(false);
  });

  it("validates every real music.json, toggle.json, and monetize-apps.json in src/data/lo with zero schema drift", () => {
    const root = path.join(process.cwd(), "src", "data", "lo");
    let checked = 0;

    function walk(dir: string): void {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (
          entry.name === "music.json" ||
          entry.name === "toggle.json" ||
          entry.name === "monetize-apps.json"
        ) {
          const raw = fs.readFileSync(full, "utf-8");
          const result = validateLoJsonString(entry.name, raw);
          expect(result.valid, `${full}: ${result.errors.join("; ")}`).toBe(true);
          expect(JSON.parse(formatLoJson(result.data!))).toEqual(JSON.parse(raw));
          checked++;
        }
      }
    }

    walk(root);
    expect(checked).toBeGreaterThan(0);
  });
});

describe("json-diff", () => {
  it("detects added and removed lines accurately and compacts unchanged context", () => {
    const before = JSON.stringify({ a: 1, b: 2, c: 3, d: 4, e: 5, f: 6, g: 7, h: 8, i: 9 }, null, 2);
    const after = JSON.stringify({ a: 1, b: 2, c: 3, d: 4, e: 55, f: 6, g: 7, h: 8, i: 9 }, null, 2);

    const diff = computeLineDiff(before, after);
    expect(diff.hasChanges).toBe(true);
    expect(diff.added).toBe(1);
    expect(diff.removed).toBe(1);

    const compact = compactDiffLines(diff.lines, 1);
    expect(compact.some((l) => l.type === "ellipsis")).toBe(true);
    expect(compact.some((l) => l.type === "add" && l.content.includes("55"))).toBe(true);
  });

  it("reports no changes when strings match", () => {
    const text = '{\n  "a": 1\n}';
    const diff = computeLineDiff(text, text);
    expect(diff.hasChanges).toBe(false);
    expect(diff.added).toBe(0);
    expect(diff.removed).toBe(0);
  });
});
